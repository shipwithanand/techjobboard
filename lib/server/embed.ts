// Meaning-based matching for AI matching (FEATURES.aiMatch): each job and each person's profile
// become a list of 512 numbers (an "embedding") so that jobs about the same kind of work sit
// close together even when they don't share skill words. Stored in Postgres with pgvector.
//
// Provider: Voyage AI voyage-4-lite ($0.02 per million tokens, first 200M free). A job is about
// 600 tokens, so reading 20,000 jobs once is ~12M tokens: inside the free allowance.
// Nothing here runs without VOYAGE_API_KEY; matching then falls back to the rules alone.
//
// Where it's used: picking which jobs to score for someone (closest first, across every live
// job) and ordering their matches. The match % people see stays the rules score, so every
// number on screen can be explained part by part.
import { readyDb } from "./db";
import { ensureUserTables } from "./users";

export const EMBED_MODEL = process.env.EMBED_MODEL || "voyage-4-lite";
export const EMBED_DIM = 512;
// EMBED_URL: a stand-in server for local tests; leave unset in real use.
const URL = process.env.EMBED_URL || "https://api.voyageai.com/v1/embeddings";

export const embedEnabled = () => !!process.env.VOYAGE_API_KEY;

export type InputType = "document" | "query";

/** Embeds up to 128 texts in one call. Retries rate limits and server errors a few times. */
export async function embedTexts(texts: string[], inputType: InputType): Promise<number[][]> {
  if (!embedEnabled()) throw new Error("VOYAGE_API_KEY is not set");
  if (!texts.length) return [];
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.VOYAGE_API_KEY}` },
      body: JSON.stringify({ input: texts, model: EMBED_MODEL, input_type: inputType, output_dimension: EMBED_DIM, truncation: true }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) {
      const d = (await res.json()) as { data: { embedding: number[]; index: number }[] };
      const out: number[][] = new Array(texts.length);
      for (const row of d.data) out[row.index] = row.embedding;
      return out;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2_000 * 2 ** attempt));
      continue;
    }
    throw new Error(`embeddings ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

/** pgvector's text form: "[0.1,0.2,...]". */
export const toVec = (v: number[]) => `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]`;
export const fromVec = (s: string): number[] => JSON.parse(s) as number[];

/** Unit length, so the dot product is the cosine similarity. */
export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/**
 * The direction to search in for one person: their profile, pulled toward jobs they said
 * "More like this" to and away from "Not for me" ones. Liked jobs count more than disliked ones,
 * because a "no" is often about one detail (pay, place) rather than the work itself.
 */
export function tasteVector(profile: number[], liked: number[][], disliked: number[][]): number[] {
  const mean = (vs: number[][]) => vs[0].map((_, i) => vs.reduce((s, v) => s + v[i], 0) / vs.length);
  let v = normalize(profile);
  if (liked.length) {
    const l = normalize(mean(liked));
    const w = Math.min(0.6, 0.2 + 0.1 * liked.length);
    v = v.map((x, i) => (1 - w) * x + w * l[i]);
  }
  if (disliked.length) {
    const d = normalize(mean(disliked));
    const w = Math.min(0.3, 0.1 + 0.05 * disliked.length);
    v = v.map((x, i) => x - w * d[i]);
  }
  return normalize(v);
}

/** Cosine similarity (0.15-0.75 in practice) to 0..1, for ordering and the "close to your work" tag. */
export const simStrength = (sim: number) => Math.max(0, Math.min(1, (sim - 0.3) / 0.35));

/* ---------- tables ---------- */

const EMBED_SQL = /* sql */ `
do $$ begin
  if not exists (select 1 from pg_extension where extname = 'vector') then
    create extension if not exists vector;
  end if;
end $$;
create table if not exists job_embed (
  job_id        bigint primary key references jobs(id) on delete cascade,
  content_hash  text not null,
  model         text not null,
  embedding     vector(${EMBED_DIM}) not null,
  made_at       timestamptz not null default now()
);
create table if not exists user_embed (
  user_id     text primary key references "auth_user" ("id") on delete cascade,
  embedding   vector(${EMBED_DIM}) not null,
  model       text not null,
  made_at     timestamptz not null default now()
);`;

let ready: Promise<boolean> | null = null;
/** Makes the tables once per server; false (and matching skips embeddings) when pgvector isn't available. */
export function ensureEmbedTables(): Promise<boolean> {
  ready ??= ensureUserTables()
    .then(() => readyDb())
    .then(async (sql) => {
      await sql.begin(async (tx) => {
        await tx.unsafe(`set local lock_timeout = '3s'`);
        await tx.unsafe(EMBED_SQL);
      });
      return true;
    })
    .catch((e) => {
      console.error("embedding tables unavailable:", e instanceof Error ? e.message : e);
      // Try again in a minute rather than on every request.
      setTimeout(() => (ready = null), 60_000);
      return false;
    });
  return ready;
}

/* ---------- jobs ---------- */

/** The words a job is embedded from: what the work is, not the company blurb or benefits. */
export function jobText(j: { title: string; family: string; level: string; skills: string[]; responsibilities: string[]; requirements: string[]; description: string }): string {
  const lines = [
    `${j.title} (${j.family}, ${j.level})`,
    j.skills.length ? `Skills: ${j.skills.join(", ")}` : "",
    j.responsibilities.length ? `Work: ${j.responsibilities.slice(0, 8).join(" ")}` : "",
    j.requirements.length ? `Wants: ${j.requirements.slice(0, 8).join(" ")}` : "",
  ].filter(Boolean);
  // Postings without bullet lists: the start of the description stands in.
  if (!j.responsibilities.length && !j.requirements.length) lines.push(j.description.replace(/\s+/g, " ").slice(0, 2000));
  return lines.join("\n").slice(0, 6000);
}

export interface EmbedSummary {
  waiting: number;
  embedded: number;
  failed: number;
  stopped?: string;
  ms: number;
}

/** Embeds open jobs that have none yet (or whose posting changed), newest first. Runs in Actions. */
export async function embedNewJobs(opts: { limit?: number; budgetMs?: number } = {}): Promise<EmbedSummary> {
  const t0 = Date.now();
  const s: EmbedSummary = { waiting: 0, embedded: 0, failed: 0, ms: 0 };
  if (!embedEnabled()) {
    s.stopped = "VOYAGE_API_KEY is not set";
    return s;
  }
  if (!(await ensureEmbedTables())) {
    s.stopped = "pgvector is not available";
    return s;
  }
  const sql = await readyDb();
  const todo = await sql<{ id: string; title: string; family: string; level: string; skills_must: string[]; skills_nice: string[]; ai_must: string[] | null; responsibilities: string[]; requirements: string[]; description: string; content_hash: string }[]>`
    select j.id, j.title, j.family, j.level, j.skills_must, j.skills_nice, a.skills_must as ai_must, j.responsibilities, j.requirements,
      left(j.description, 2500) as description, j.content_hash
    from jobs j join companies c on c.id = j.company_id
    left join job_ai a on a.job_id = j.id
    left join job_embed e on e.job_id = j.id
    where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active
      and (e.job_id is null or e.content_hash <> j.content_hash or e.model <> ${EMBED_MODEL})
    order by j.posted_at desc, j.id desc
    limit ${opts.limit ?? Number(process.env.EMBED_PER_RUN ?? 4000)}`;
  s.waiting = todo.length;
  const budget = opts.budgetMs ?? 8 * 60_000;
  for (let i = 0; i < todo.length && Date.now() - t0 < budget; i += 64) {
    const batch = todo.slice(i, i + 64);
    try {
      const vecs = await embedTexts(
        batch.map((j) => jobText({ ...j, skills: j.ai_must?.length ? j.ai_must : [...j.skills_must, ...j.skills_nice] })),
        "document",
      );
      await sql.begin(async (tx) => {
        for (let k = 0; k < batch.length; k++) {
          await tx`insert into job_embed (job_id, content_hash, model, embedding) values (${batch[k].id}, ${batch[k].content_hash}, ${EMBED_MODEL}, ${toVec(vecs[k])}::vector)
            on conflict (job_id) do update set content_hash = excluded.content_hash, model = excluded.model, embedding = excluded.embedding, made_at = now()`;
        }
      });
      s.embedded += batch.length;
    } catch (e) {
      s.failed += batch.length;
      console.error("embed batch failed", e instanceof Error ? e.message : e);
      if (s.embedded === 0 && s.failed >= 128) {
        s.stopped = "too many failures";
        break;
      }
    }
  }
  s.ms = Date.now() - t0;
  return s;
}

/* ---------- people ---------- */

/** What a person is embedded from: the kind of work they do and want. */
export function profileText(p: { roles: string[]; titles?: string[]; level: string; years: number; skills: string[]; summary: string }): string {
  return [
    p.titles?.length ? `Wants a job as ${p.titles.join(" or ")}.` : "",
    p.roles.length ? `Looking for ${p.roles.join(" or ")} roles, ${p.level} level, ${p.years} years of experience.` : `${p.level} level, ${p.years} years of experience.`,
    p.skills.length ? `Skills: ${p.skills.join(", ")}` : "",
    p.summary,
  ].filter(Boolean).join("\n");
}

/** Saves a person's profile embedding. Best effort: matching works without it. */
export async function embedProfile(userId: string, p: Parameters<typeof profileText>[0]): Promise<void> {
  if (!embedEnabled() || !(await ensureEmbedTables())) return;
  try {
    const [v] = await embedTexts([profileText(p)], "query");
    const sql = await readyDb();
    await sql`insert into user_embed (user_id, embedding, model) values (${userId}, ${toVec(v)}::vector, ${EMBED_MODEL})
      on conflict (user_id) do update set embedding = excluded.embedding, model = excluded.model, made_at = now()`;
  } catch (e) {
    console.error("profile embedding failed", e instanceof Error ? e.message : e);
  }
}

/**
 * The person's search direction (profile + likes - dislikes), or null when there's no profile
 * embedding yet. Uses their last 40 reactions.
 */
export async function userTaste(userId: string): Promise<number[] | null> {
  if (!(await ensureEmbedTables())) return null;
  const sql = await readyDb();
  const [u] = await sql<{ e: string }[]>`select embedding::text as e from user_embed where user_id = ${userId} and model = ${EMBED_MODEL}`;
  if (!u) return null;
  const fb = await sql<{ verdict: string; e: string }[]>`
    select f.verdict, je.embedding::text as e
    from (select job_id, verdict from user_job_feedback where user_id = ${userId} order by created_at desc limit 40) f
    join job_embed je on je.job_id = f.job_id`;
  return tasteVector(
    fromVec(u.e),
    fb.filter((r) => r.verdict === "like").map((r) => fromVec(r.e)),
    fb.filter((r) => r.verdict === "dislike").map((r) => fromVec(r.e)),
  );
}
