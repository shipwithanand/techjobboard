// Has the AI read every open job once (FEATURES.aiMatch). Runs after each job collection in
// GitHub Actions (npm run ai-read-jobs), newest jobs first, until AI_READ_PER_RUN jobs or the
// time budget. A posting that changes (new content_hash) is read again, and so is every job read
// with an older prompt (AI_READ_VERSION). About $0.0004 a job.
import { AI_MODEL, AiCreditError, AiLimitError, aiEnabled, JOB_PROMPT, JOB_TEXT_MAX, readJob, ROLE_TYPES } from "./ai";
import { readyDb } from "./db";

/** Bump when JOB_PROMPT asks for something new: every open job is read once more. */
export const AI_READ_VERSION = 2;

/**
 * The kinds of job the site lists when the AI tech check is on. Change with the AI_TECH_KEEP
 * variable, e.g. "software,qa_test,data_analytics,design" to add designers. No re-read needed.
 */
export function techKeep(env = process.env.AI_TECH_KEEP): string[] {
  const keep = (env ?? "").split(",").map((s) => s.trim()).filter((s) => (ROLE_TYPES as readonly string[]).includes(s));
  return keep.length ? keep : ["software", "qa_test", "data_analytics"];
}

export const techCheckOn = () => process.env.AI_TECH_CHECK === "1";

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
  /** Open jobs hidden as not tech after this run (0 when AI_TECH_CHECK is off). */
  hiddenNotTech?: number;
  /** Calls retried after a rate-limit answer (429). */
  retried?: number;
  stopped?: string;
  ms: number;
}

export async function readNewJobs(opts: { limit?: number; budgetMs?: number; concurrency?: number } = {}): Promise<AiReadSummary> {
  const t0 = Date.now();
  const limit = opts.limit ?? Number(process.env.AI_READ_PER_RUN ?? 1500);
  const budget = opts.budgetMs ?? 20 * 60_000;
  const concurrency = opts.concurrency ?? Number(process.env.AI_READ_CONCURRENCY ?? 6);
  const s: AiReadSummary = { waiting: 0, read: 0, failed: 0, ms: 0 };
  if (!aiEnabled()) {
    s.stopped = "ANTHROPIC_API_KEY is not set";
    return s;
  }
  const sql = await readyDb();
  const todo = await sql<{ id: string; title: string; company: string; description: string; requirements: string[]; responsibilities: string[]; content_hash: string }[]>`
    select j.id, j.title, c.name as company, j.description, j.requirements, j.responsibilities, j.content_hash
    from jobs j join companies c on c.id = j.company_id
    left join job_ai a on a.job_id = j.id
    where j.closed_at is null and j.duplicate_of is null and c.active
      and (a.job_id is null or a.content_hash <> j.content_hash or a.version < ${AI_READ_VERSION})
    order by j.posted_at desc, j.id desc
    limit ${limit}`;
  s.waiting = todo.length;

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
 * Hides open jobs the AI says aren't tech (jobs.ai_not_tech), or shows them all again when
 * AI_TECH_CHECK is off. Runs after every read, so switching the variable takes effect next run.
 * Jobs the AI hasn't read yet stay visible: the title rules already let them in.
 */
export async function applyTechCheck(on = techCheckOn(), keep = techKeep()): Promise<number> {
  const sql = await readyDb();
  if (!on) {
    await sql`update jobs set ai_not_tech = false where ai_not_tech`;
    return 0;
  }
  await sql`update jobs j set ai_not_tech = (a.role_type is not null and not (a.role_type = any(${keep}::text[])))
            from job_ai a where a.job_id = j.id and j.closed_at is null
              and j.ai_not_tech is distinct from (a.role_type is not null and not (a.role_type = any(${keep}::text[])))`;
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from jobs where closed_at is null and ai_not_tech`;
  return r.n;
}
