// Has the AI read every open job once (FEATURES.aiMatch). Runs after each job collection in
// GitHub Actions (npm run ai-read-jobs), newest jobs first, until AI_READ_PER_RUN jobs or the
// time budget. A posting that changes (new content_hash) is read again. About $0.0003 a job.
import { AI_MODEL, AiLimitError, aiEnabled, readJob } from "./ai";
import { readyDb } from "./db";

export interface AiReadSummary {
  waiting: number;
  read: number;
  failed: number;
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
      and (a.job_id is null or a.content_hash <> j.content_hash)
    order by j.posted_at desc, j.id desc
    limit ${limit}`;
  s.waiting = todo.length;

  let i = 0;
  const worker = async () => {
    while (i < todo.length && !s.stopped && Date.now() - t0 < budget) {
      const j = todo[i++];
      const text = [
        j.requirements.length ? `Requirements:\n- ${j.requirements.join("\n- ")}` : "",
        j.responsibilities.length ? `Responsibilities:\n- ${j.responsibilities.join("\n- ")}` : "",
        j.description,
      ].filter(Boolean).join("\n\n");
      try {
        const r = await readJob({ title: j.title, company: j.company, text });
        await sql`insert into job_ai (job_id, content_hash, skills_must, skills_nice, years_min, model)
                  values (${j.id}, ${j.content_hash}, ${r.must_have}, ${r.nice_to_have}, ${r.years_min}, ${AI_MODEL})
                  on conflict (job_id) do update set content_hash = excluded.content_hash, skills_must = excluded.skills_must,
                    skills_nice = excluded.skills_nice, years_min = excluded.years_min, model = excluded.model, read_at = now()`;
        s.read++;
      } catch (e) {
        if (e instanceof AiLimitError) {
          s.stopped = "daily AI limit reached";
          break;
        }
        s.failed++;
        console.error("ai read failed", j.id, e instanceof Error ? e.message : e);
        // Something is wrong for every job (bad key, outage): stop early instead of failing 1,500 times.
        if (s.failed >= 20 && s.read === 0) s.stopped = "too many failures";
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  s.ms = Date.now() - t0;
  return s;
}
