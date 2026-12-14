// Resume files for tailoring (FEATURES.resumeTailor): one current file per person, kept in a
// private Cloudflare R2 bucket. A new upload replaces the old file (which is deleted from R2);
// "Delete my resume" on the profile removes the file, its text and every tailored version.
//
// R2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET. Without them
// (local runs and tests) the file is kept in Postgres instead.
import { AwsClient } from "aws4fetch";
import type { Block, ResumeKind, ResumeMeta, Tailored } from "../tailor/types";
import { readyDb } from "./db";
import { ensureUserTables } from "./users";

export const MAX_RESUME_BYTES = 3 * 1024 * 1024;

const SCHEMA = `
create table if not exists user_resumes (
  user_id      text primary key references "auth_user" ("id") on delete cascade,
  name         text not null,
  kind         text not null,          -- docx | pdf | text
  size         int not null default 0,
  r2_key       text,                   -- the file in R2, or null when it's kept in data
  data         bytea,                  -- the file, only when R2 isn't set up
  blocks       jsonb not null,         -- the resume's lines with their look (lib/tailor/types.ts)
  uploaded_at  timestamptz not null default now()
);
-- The latest tailored resume per person and job, with their own edits.
create table if not exists user_tailored (
  user_id     text not null references "auth_user" ("id") on delete cascade,
  job_id      bigint not null,
  result      jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, job_id)
);
`;

let ready: Promise<void> | null = null;
export async function ensureResumeTables() {
  ready ??= ensureUserTables()
    .then(() => readyDb())
    .then((sql) => sql.unsafe(SCHEMA))
    .then(() => undefined)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

/* ---------- R2 ---------- */

const r2On = () => !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);
let aws: AwsClient | null = null;
const r2 = () => (aws ??= new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!, service: "s3", region: "auto" }));
const r2Url = (key: string) => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function r2Put(key: string, body: Uint8Array, type: string) {
  const res = await r2().fetch(r2Url(key), { method: "PUT", body: body as unknown as BodyInit, headers: { "Content-Type": type } });
  if (!res.ok) throw new Error(`R2 upload failed (${res.status})`);
}
async function r2Get(key: string): Promise<Uint8Array | null> {
  const res = await r2().fetch(r2Url(key));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 download failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
async function r2Delete(key: string) {
  const res = await r2().fetch(r2Url(key), { method: "DELETE" });
  if (!res.ok && res.status !== 404) console.error("R2 delete failed", res.status, key);
}

export const MIME: Record<ResumeKind, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  text: "text/plain; charset=utf-8",
};

/* ---------- the person's resume ---------- */

interface Row {
  name: string;
  kind: ResumeKind;
  size: number;
  r2_key: string | null;
  uploaded_at: Date;
}
const meta = (r: Row): ResumeMeta => ({ name: r.name, kind: r.kind, size: r.size, uploadedAt: r.uploaded_at.toISOString() });

export async function getResumeMeta(userId: string): Promise<ResumeMeta | null> {
  await ensureResumeTables();
  const sql = await readyDb();
  const [r] = await sql<Row[]>`select name, kind, size, r2_key, uploaded_at from user_resumes where user_id = ${userId}`;
  return r ? meta(r) : null;
}

export async function getResumeBlocks(userId: string): Promise<Block[] | null> {
  await ensureResumeTables();
  const sql = await readyDb();
  const [r] = await sql<{ blocks: Block[] }[]>`select blocks from user_resumes where user_id = ${userId}`;
  return r?.blocks ?? null;
}

export async function getResumeFile(userId: string): Promise<{ meta: ResumeMeta; bytes: Uint8Array } | null> {
  await ensureResumeTables();
  const sql = await readyDb();
  const [r] = await sql<(Row & { data: Buffer | null })[]>`select name, kind, size, r2_key, data, uploaded_at from user_resumes where user_id = ${userId}`;
  if (!r) return null;
  const bytes = r.r2_key ? await r2Get(r.r2_key) : r.data ? new Uint8Array(r.data) : null;
  return bytes ? { meta: meta(r), bytes } : null;
}

/** Saves a new resume file, replacing (and deleting) the old one and its tailored versions. */
export async function saveResume(userId: string, f: { name: string; kind: ResumeKind; bytes: Uint8Array; blocks: Block[] }): Promise<ResumeMeta> {
  await ensureResumeTables();
  const sql = await readyDb();
  const [old] = await sql<{ r2_key: string | null }[]>`select r2_key from user_resumes where user_id = ${userId}`;
  let key: string | null = null;
  if (r2On()) {
    const ext = f.kind === "text" ? "txt" : f.kind;
    key = `resumes/${userId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    await r2Put(key, f.bytes, MIME[f.kind]);
  }
  const [r] = await sql<Row[]>`
    insert into user_resumes (user_id, name, kind, size, r2_key, data, blocks, uploaded_at)
    values (${userId}, ${f.name}, ${f.kind}, ${f.bytes.length}, ${key}, ${key ? null : Buffer.from(f.bytes)}, ${sql.json(f.blocks as never)}, now())
    on conflict (user_id) do update set name = excluded.name, kind = excluded.kind, size = excluded.size, r2_key = excluded.r2_key,
      data = excluded.data, blocks = excluded.blocks, uploaded_at = now()
    returning name, kind, size, r2_key, uploaded_at`;
  // Tailored versions were made from the old resume.
  await sql`delete from user_tailored where user_id = ${userId}`;
  if (old?.r2_key && old.r2_key !== key) await r2Delete(old.r2_key);
  return meta(r);
}

export async function deleteResume(userId: string) {
  await ensureResumeTables();
  const sql = await readyDb();
  const [old] = await sql<{ r2_key: string | null }[]>`delete from user_resumes where user_id = ${userId} returning r2_key`;
  await sql`delete from user_tailored where user_id = ${userId}`;
  if (old?.r2_key) await r2Delete(old.r2_key);
}

/* ---------- tailored versions ---------- */

export async function getTailored(userId: string, jobId: number): Promise<Tailored | null> {
  await ensureResumeTables();
  const sql = await readyDb();
  const [r] = await sql<{ result: Tailored }[]>`select result from user_tailored where user_id = ${userId} and job_id = ${jobId}`;
  return r?.result ?? null;
}

export async function putTailored(userId: string, t: Tailored) {
  await ensureResumeTables();
  const sql = await readyDb();
  await sql`insert into user_tailored (user_id, job_id, result) values (${userId}, ${t.jobId}, ${sql.json(t as never)})
            on conflict (user_id, job_id) do update set result = excluded.result, updated_at = now()`;
}
