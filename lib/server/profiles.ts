// AI matching (FEATURES.aiMatch), server side: each signed-in person's profile, their top
// matches across every open job, and "Why do I fit?" notes. Tables: see USERS_SCHEMA_SQL.
import { cleanProfile, dealBreaker, nearbyFamilies, scoreJob, type MatchJob } from "../ai-match";
import { FAMILIES } from "../constants";
import type { EmploymentType, Job, Level, Profile, WorkSetting } from "../types";
import { AiLimitError, explainFit, readResume, type FitNote, type ResumeReading } from "./ai";
import { readyDb } from "./db";
import { getJobsByIds } from "./jobs";
import { ensureUserTables } from "./users";

/** Resume reads one person may ask for per day. */
export const RESUME_READS_PER_DAY = Number(process.env.AI_RESUME_READS_PER_DAY ?? 5);
/** "Why do I fit?" answers one person may ask for per day (cached answers don't count). */
export const FIT_NOTES_PER_DAY = Number(process.env.AI_FIT_NOTES_PER_DAY ?? 30);

interface ProfileRow {
  resume_name: string;
  roles: string[];
  level: Level;
  years: number;
  skills: string[];
  setting: string;
  min_pay: number;
  needs_visa: boolean;
  no_clearance: boolean;
  no_contract: boolean;
  daily_email: boolean;
  summary: string;
}

export const fromRow = (r: ProfileRow): Profile => ({
  resumeName: r.resume_name,
  roles: r.roles,
  level: r.level,
  years: r.years,
  skills: r.skills,
  setting: r.setting as WorkSetting | "",
  minPay: r.min_pay,
  needsVisa: r.needs_visa,
  noClearance: r.no_clearance,
  noContract: r.no_contract,
  dailyEmail: r.daily_email,
  summary: r.summary,
});

export async function getProfile(userId: string): Promise<Profile | null> {
  await ensureUserTables();
  const sql = await readyDb();
  const [r] = await sql<ProfileRow[]>`select * from user_profiles where user_id = ${userId}`;
  return r ? fromRow(r) : null;
}

/** Save the whole profile (onboarding's last step, or the edit page). Returns null for bad input. */
export async function saveProfile(userId: string, input: unknown): Promise<Profile | null> {
  const p = cleanProfile(input, FAMILIES);
  if (!p) return null;
  await ensureUserTables();
  const sql = await readyDb();
  await sql.begin(async (tx) => {
    await tx`insert into user_profiles (user_id, resume_name, roles, level, years, skills, setting, min_pay, needs_visa, no_clearance, no_contract, daily_email, summary)
      values (${userId}, ${p.resumeName}, ${p.roles}, ${p.level}, ${p.years}, ${p.skills}, ${p.setting}, ${p.minPay}, ${p.needsVisa}, ${p.noClearance}, ${p.noContract}, ${p.dailyEmail}, ${p.summary})
      on conflict (user_id) do update set resume_name = excluded.resume_name, roles = excluded.roles, level = excluded.level, years = excluded.years,
        skills = excluded.skills, setting = excluded.setting, min_pay = excluded.min_pay, needs_visa = excluded.needs_visa,
        no_clearance = excluded.no_clearance, no_contract = excluded.no_contract, daily_email = excluded.daily_email,
        summary = excluded.summary, updated_at = now()`;
    // Old "Why do I fit?" answers were about the old profile.
    await tx`delete from user_fit_notes where user_id = ${userId}`;
  });
  return p;
}

export async function deleteProfile(userId: string) {
  await ensureUserTables();
  const sql = await readyDb();
  await sql`delete from user_profiles where user_id = ${userId}`;
  await sql`delete from user_fit_notes where user_id = ${userId}`;
}

/** Counts one AI use for this person today, or returns false when they're at today's limit. */
async function takeCall(userId: string, kind: "resume" | "explain", max: number): Promise<boolean> {
  const sql = await readyDb();
  const r = await sql`insert into user_ai_calls (user_id, day, kind, calls) values (${userId}, current_date, ${kind}, 1)
    on conflict (user_id, day, kind) do update set calls = user_ai_calls.calls + 1 where user_ai_calls.calls < ${max}`;
  return r.count > 0;
}

export type ResumeResult = { ok: true; reading: ResumeReading } | { ok: false; status: number; error: string };

/** Has the AI read a resume's text. Nothing is saved here: onboarding saves the profile at the end. */
export async function readResumeFor(userId: string, text: string): Promise<ResumeResult> {
  await ensureUserTables();
  if (!(await takeCall(userId, "resume", RESUME_READS_PER_DAY))) {
    return { ok: false, status: 429, error: `You can read ${RESUME_READS_PER_DAY} resumes a day. Fill in the next step yourself, or try again tomorrow.` };
  }
  try {
    return { ok: true, reading: await readResume(text) };
  } catch (e) {
    if (e instanceof AiLimitError) return { ok: false, status: 429, error: e.message };
    console.error("resume read failed", e instanceof Error ? e.message : e);
    return { ok: false, status: 502, error: "We couldn't read that resume just now. Try again, or fill in the next step yourself." };
  }
}

/* ---------- top matches ---------- */

interface ScoreRow {
  id: string;
  family: string;
  level: Level;
  yoe: string;
  setting: WorkSetting;
  location: string;
  pay_min: number | null;
  pay_max: number | null;
  skills_must: string[];
  skills_nice: string[];
  visa_sponsorship: "yes" | "no" | null;
  employment_type: EmploymentType | null;
  clearance_required: boolean;
  posted_at: Date;
  ai_must: string[] | null;
  ai_nice: string[] | null;
  ai_years: number | null;
}

const toMatchJob = (r: ScoreRow): MatchJob => ({
  family: r.family,
  level: r.level,
  yoe: r.yoe || (r.ai_years != null ? `${r.ai_years}+ yrs` : ""),
  setting: r.setting,
  location: r.location,
  pay: r.pay_min != null && r.pay_max != null ? [r.pay_min, r.pay_max] : null,
  mustHave: r.ai_must?.length ? r.ai_must : r.skills_must,
  niceToHave: r.ai_must?.length ? r.ai_nice ?? [] : r.skills_nice,
  visa: r.visa_sponsorship,
  clearance: r.clearance_required,
  employmentType: r.employment_type,
});

export interface TopMatches {
  jobs: Job[];
  /** Job id -> match %. */
  scores: Record<number, number>;
}

/**
 * The person's best matches among open jobs: scored on the server over every open job of the
 * roles they want (and nearby ones), posted in the last 30 days. Deal-breakers are left out.
 */
export async function topMatches(
  p: Profile,
  opts: { limit?: number; minScore?: number; hidden?: string[]; firstSeen?: { after: Date; before: Date } } = {},
): Promise<TopMatches> {
  const sql = await readyDb();
  const fams = nearbyFamilies(p.roles);
  const conds = [sql`j.closed_at is null`, sql`j.duplicate_of is null`, sql`c.active`, sql`j.posted_at > now() - interval '30 days'`];
  if (fams.length) conds.push(sql`j.family = any(${fams}::text[])`);
  if (p.needsVisa) conds.push(sql`j.visa_sponsorship is distinct from 'no'`);
  if (p.noClearance) conds.push(sql`not j.clearance_required`);
  if (p.noContract) conds.push(sql`coalesce(j.employment_type, 'full_time') not in ('contract', 'temporary')`);
  if (opts.hidden?.length) conds.push(sql`not (c.slug = any(${opts.hidden}::text[]))`);
  if (opts.firstSeen) {
    conds.push(sql`j.first_seen_at >= ${opts.firstSeen.after} and j.first_seen_at < ${opts.firstSeen.before}`);
    conds.push(sql`j.posted_at > ${opts.firstSeen.before}::timestamptz - interval '14 days'`);
  }
  const where = conds.reduce((a, b) => sql`${a} and ${b}`);
  const rows = await sql<ScoreRow[]>`
    select j.id, j.family, j.level, j.yoe, j.setting, j.location, j.pay_min, j.pay_max, j.skills_must, j.skills_nice,
      j.visa_sponsorship, j.employment_type, j.clearance_required, j.posted_at,
      a.skills_must as ai_must, a.skills_nice as ai_nice, a.years_min as ai_years
    from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id
    where ${where}
    order by j.posted_at desc limit 5000`;

  const scored = rows
    .map((r) => ({ id: Number(r.id), job: toMatchJob(r), posted: r.posted_at.getTime() }))
    .filter((x) => !dealBreaker(x.job, p))
    .map((x) => ({ ...x, score: scoreJob(x.job, p).score }))
    .filter((x) => x.score >= (opts.minScore ?? 0))
    .sort((a, b) => b.score - a.score || b.posted - a.posted)
    .slice(0, opts.limit ?? 50);

  const byId = new Map((await getJobsByIds(scored.map((x) => x.id))).map((j) => [j.id, j]));
  const jobs = scored.map((x) => byId.get(x.id)).filter((j): j is Job => !!j);
  return { jobs, scores: Object.fromEntries(scored.map((x) => [x.id, x.score])) };
}

/* ---------- "Why do I fit?" ---------- */

export type FitResult = { ok: true; note: FitNote; cached: boolean } | { ok: false; status: number; error: string };

export async function fitNote(userId: string, jobId: number): Promise<FitResult> {
  await ensureUserTables();
  const sql = await readyDb();
  const [cached] = await sql<FitNote[]>`select fit, gaps, tip from user_fit_notes where user_id = ${userId} and job_id = ${jobId}`;
  if (cached) return { ok: true, note: cached, cached: true };
  const p = await getProfile(userId);
  if (!p) return { ok: false, status: 409, error: "Set up your profile first." };
  const [job] = await sql<{ title: string; company: string; description: string; requirements: string[] }[]>`
    select j.title, c.name as company, j.description, j.requirements from jobs j join companies c on c.id = j.company_id where j.id = ${jobId}`;
  if (!job) return { ok: false, status: 404, error: "That job is gone." };
  if (!(await takeCall(userId, "explain", FIT_NOTES_PER_DAY))) {
    return { ok: false, status: 429, error: `You've used today's ${FIT_NOTES_PER_DAY} AI answers. The breakdown above still works, and you get more tomorrow.` };
  }
  try {
    const text = [job.requirements.length ? `Requirements:\n- ${job.requirements.join("\n- ")}` : "", job.description].filter(Boolean).join("\n\n");
    const note = await explainFit(p, { title: job.title, company: job.company, text });
    await sql`insert into user_fit_notes (user_id, job_id, fit, gaps, tip) values (${userId}, ${jobId}, ${note.fit}, ${note.gaps}, ${note.tip})
              on conflict (user_id, job_id) do nothing`;
    return { ok: true, note, cached: false };
  } catch (e) {
    if (e instanceof AiLimitError) return { ok: false, status: 429, error: e.message };
    console.error("fit note failed", e instanceof Error ? e.message : e);
    return { ok: false, status: 502, error: "The AI couldn't answer just now. Try again in a minute." };
  }
}
