// Has the AI read every open job once (FEATURES.aiMatch). Runs after each job collection in
// GitHub Actions (npm run ai-read-jobs), newest jobs first, until AI_READ_PER_RUN jobs or the
// time budget; AI_READ_NEW_HOURS limits it to jobs found recently. A posting that changes (new content_hash) is read again, and so is every job read
// with an older prompt (AI_READ_VERSION). About $0.0004 a job.
import { AI_MODEL, AiCreditError, AiLimitError, aiEnabled, JOB_PROMPT, JOB_TEXT_MAX, readJob, ROLE_TYPES, triageTitles } from "./ai";
import { readyDb } from "./db";

/** Bump when JOB_PROMPT asks for something new: every open job is read once more. */
export const AI_READ_VERSION = 2;

/** Titles sorted per call in the first, cheap pass. */
const TITLE_BATCH = 100;

/**
 * The kinds of job the site lists when the AI tech check is on. Change with the AI_TECH_KEEP
 * variable, e.g. "software,qa_test,data_analytics,design" to add designers. No re-read needed.
 */
export function techKeep(env = process.env.AI_TECH_KEEP): string[] {
  const keep = (env ?? "").split(",").map((s) => s.trim()).filter((s) => (ROLE_TYPES as readonly string[]).includes(s));
  return keep.length ? keep : ["software", "qa_test", "data_analytics"];
}

export const techCheckOn = () => process.env.AI_TECH_CHECK === "1";

/**
 * Whether the collector leaves out jobs the AI removed (skipped_jobs). On unless AI_TECH_CHECK is
 * set to something other than 1: the site (Vercel) collects Workday companies without that
 * variable, and records only exist when the check ran. Ignoring them made every collection add
 * those jobs back and the AI read them again (Dec 14-22, about $2.70 a day).
 */
export const skipRecordsOn = () => !process.env.AI_TECH_CHECK || techCheckOn();

/** Rough input tokens of one job read: prompt + schema + posting (about 3.5 characters a token). */
export const jobReadTokens = (textChars: number) => Math.ceil((JOB_PROMPT.length + 2500 + Math.min(textChars, JOB_TEXT_MAX)) / 3.5);

/** The API status of an error (429 = rate limited) and how long it asks us to wait, in ms. */
export function rateLimitWait(e: unknown): number | null {
  const err = e as { status?: number; headers?: Headers | Record<string, string> } | null;
  if (!err || err.status !== 429) return null;
  const h = err.headers;
  const raw = h ? (typeof (h as Headers).get === "function" ? (h as Headers).get("retry-after") : (h as Record<string, string>)["retry-after"]) : null;
  const sec = Number(raw);
  return Math.min(Math.max(Number.isFinite(sec) && sec > 0 ? sec * 1000 : 20_000, 5_000), 90_000);
}

/**
 * Keeps estimated input tokens under a per-minute limit (the API's is 500,000 for Haiku on this
 * account; we aim for AI_INPUT_TPM, default 400,000). take() waits until the last 60 seconds have
 * room for the next call. pause() holds every worker after a 429.
 */
export class TokenPacer {
  private log: { at: number; n: number }[] = [];
  private until = 0;
  constructor(private perMinute: number, private now = () => Date.now(), private sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))) {}
  pause(ms: number) {
    this.until = Math.max(this.until, this.now() + ms);
  }
  async take(n: number) {
    for (;;) {
      const t = this.now();
      if (t < this.until) {
        await this.sleep(this.until - t);
        continue;
      }
      this.log = this.log.filter((x) => t - x.at < 60_000);
      const used = this.log.reduce((a, x) => a + x.n, 0);
      if (used + n <= this.perMinute || this.log.length === 0) {
        this.log.push({ at: t, n });
        return;
      }
      await this.sleep(Math.max(60_000 - (t - this.log[0].at), 50));
    }
  }
}

export interface AiReadSummary {
  waiting: number;
  read: number;
  failed: number;
  /** Jobs deleted as not tech in this run (kept in skipped_jobs; 0 when AI_TECH_CHECK is off). */
  hiddenNotTech?: number;
  /** Title-sorting calls (step 1) and jobs they found clearly not tech (no full read). */
  titleCalls?: number;
  notTechByTitle?: number;
  /** Calls retried after a rate-limit answer (429). */
  retried?: number;
  stopped?: string;
  ms: number;
}

type Todo = { id: string; title: string; company: string; department: string | null; description: string; requirements: string[]; responsibilities: string[]; content_hash: string; fresh: boolean };

export async function readNewJobs(opts: { limit?: number; budgetMs?: number; concurrency?: number; newHours?: number } = {}): Promise<AiReadSummary> {
  const t0 = Date.now();
  const limit = opts.limit ?? Number(process.env.AI_READ_PER_RUN ?? 1500);
  const budget = opts.budgetMs ?? 20 * 60_000;
  const concurrency = opts.concurrency ?? Number(process.env.AI_READ_CONCURRENCY ?? 6);
  // Only jobs first seen in the last N hours (0 = every open job not read yet).
  const newHours = opts.newHours ?? Number(process.env.AI_READ_NEW_HOURS || 0);
  const s: AiReadSummary = { waiting: 0, read: 0, failed: 0, ms: 0 };
  if (!aiEnabled()) {
    s.stopped = "ANTHROPIC_API_KEY is not set";
    return s;
  }
  const sql = await readyDb();
  let todo: Todo[] = await sql<{ id: string; title: string; company: string; department: string | null; description: string; requirements: string[]; responsibilities: string[]; content_hash: string; fresh: boolean }[]>`
    select j.id, j.title, c.name as company, j.department, j.description, j.requirements, j.responsibilities, j.content_hash,
      (a.job_id is null) as fresh
    from jobs j join companies c on c.id = j.company_id
    left join job_ai a on a.job_id = j.id
    where j.closed_at is null and j.duplicate_of is null and c.active
      and (a.job_id is null or a.content_hash <> j.content_hash or a.version < ${AI_READ_VERSION})
      ${newHours > 0 ? sql`and j.first_seen_at > now() - ${newHours} * interval '1 hour'` : sql``}
    order by j.posted_at desc, j.id desc
    limit ${limit}`;
  s.waiting = todo.length;

  // Step 1 (tech check on): sort the titles of jobs never read before, ~100 per call. Clear
  // non-tech titles get a title-only reading (removed below by applyTechCheck) and skip the
  // full read; tech and unsure ones go on to step 2.
  if (techCheckOn()) {
    const fresh = todo.filter((j) => j.fresh);
    const dropped = new Set<string>();
    for (let k = 0; k < fresh.length && !s.stopped; k += TITLE_BATCH) {
      const batch = fresh.slice(k, k + TITLE_BATCH);
      try {
        const verdicts = await triageTitles(batch);
        s.titleCalls = (s.titleCalls ?? 0) + 1;
        const rows = batch.flatMap((j, n) => verdicts[n].verdict !== "not_tech" ? [] : [{
          job_id: j.id, content_hash: j.content_hash, version: AI_READ_VERSION, model: `${AI_MODEL} (title)`,
          role_type: verdicts[n].role_type, role_reason: "From the title alone.",
        }]);
        if (rows.length) {
          await sql`insert into job_ai ${sql(rows)} on conflict (job_id) do update set content_hash = excluded.content_hash,
                    version = excluded.version, model = excluded.model, role_type = excluded.role_type, role_reason = excluded.role_reason, read_at = now()`;
          for (const r of rows) dropped.add(r.job_id);
        }
      } catch (e) {
        if (e instanceof AiLimitError) s.stopped = "daily AI limit reached";
        else console.error("title sort failed", e instanceof Error ? e.message : e); // those jobs just get the full read
      }
    }
    s.notTechByTitle = dropped.size;
    todo = todo.filter((j) => !dropped.has(j.id));
  }

  // Rate limits: pace by estimated input tokens, and on a 429 wait (as the API says) and put the
  // job back in the queue, up to 6 tries, instead of counting it as failed.
  const pacer = new TokenPacer(Number(process.env.AI_INPUT_TPM ?? 400_000));
  const queue = todo.map((j) => ({ j, tries: 0 }));
  const worker = async () => {
    while (queue.length && !s.stopped && Date.now() - t0 < budget) {
      const item = queue.shift()!;
      const j = item.j;
      const text = [
        j.requirements.length ? `Requirements:\n- ${j.requirements.join("\n- ")}` : "",
        j.responsibilities.length ? `Responsibilities:\n- ${j.responsibilities.join("\n- ")}` : "",
        j.description,
      ].filter(Boolean).join("\n\n");
      try {
        await pacer.take(jobReadTokens(text.length));
        const r = await readJob({ title: j.title, company: j.company, text });
        const row = {
          job_id: j.id, content_hash: j.content_hash, version: AI_READ_VERSION, model: AI_MODEL,
          skills_must: r.must_have, skills_nice: r.nice_to_have, keywords: r.keywords, years_min: r.years_min,
          role_type: r.role_type, role_reason: r.role_reason, summary: r.summary, visa: r.visa, clearance: r.clearance,
          remote_states: r.remote_states, pay_min: r.pay_min, pay_max: r.pay_max, level: r.level,
        };
        const cols = Object.keys(row) as (keyof typeof row)[];
        await sql`insert into job_ai ${sql(row, cols)}
                  on conflict (job_id) do update set ${sql(Object.fromEntries(cols.filter((c) => c !== "job_id").map((c) => [c, row[c]])))}, read_at = now()`;
        s.read++;
      } catch (e) {
        if (e instanceof AiLimitError) {
          s.stopped = "daily AI limit reached";
          break;
        }
        if (e instanceof AiCreditError) {
          s.stopped = "the API account is out of credit";
          break;
        }
        const wait = rateLimitWait(e);
        if (wait != null && item.tries < 5) {
          item.tries++;
          s.retried = (s.retried ?? 0) + 1;
          pacer.pause(wait);
          queue.push(item);
          continue;
        }
        s.failed++;
        console.error("ai read failed", j.id, e instanceof Error ? e.message : e);
        // Something is wrong for every job (bad key, outage): stop early instead of failing 1,500 times.
        if (s.failed >= 20 && s.read === 0) s.stopped = "too many failures";
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  s.hiddenNotTech = await applyTechCheck();
  s.ms = Date.now() - t0;
  return s;
}

/**
 * With AI_TECH_CHECK=1, deletes jobs the AI says aren't one of the kinds we list (AI_TECH_KEEP)
 * and keeps a small skipped_jobs record so the collector doesn't add them back. Runs after every
 * read. Jobs the AI hasn't read yet stay: the title rules already let them in. With the check off
 * (or a kind added to AI_TECH_KEEP) the skip records stop applying, and the next collection adds
 * those jobs back as new. Returns how many jobs were removed in this call.
 */
export async function applyTechCheck(on = techCheckOn(), keep = techKeep()): Promise<number> {
  const sql = await readyDb();
  // Old flag from before deletion: nothing is hidden any more.
  await sql`update jobs set ai_not_tech = false where ai_not_tech`;
  if (!on) return 0;
  return sql.begin(async (tx) => {
    const gone = await tx<{ id: string }[]>`
      with bad as (
        select j.id, j.company_id, j.ats_job_id, j.content_hash, a.role_type, j.title
        from jobs j join job_ai a on a.job_id = j.id
        where a.role_type is not null and not (a.role_type = any(${keep}::text[]))
          and a.content_hash = j.content_hash
      ), saved as (
        insert into skipped_jobs (company_id, ats_job_id, content_hash, role_type, title)
        select company_id, ats_job_id, content_hash, role_type, left(title, 200) from bad
        on conflict (company_id, ats_job_id) do update set content_hash = excluded.content_hash,
          role_type = excluded.role_type, title = excluded.title, skipped_at = now()
      )
      delete from jobs j using bad where j.id = bad.id
      returning j.id`;
    return gone.length;
  });
}
