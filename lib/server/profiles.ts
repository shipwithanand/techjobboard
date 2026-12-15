// AI matching (FEATURES.aiMatch), server side: each signed-in person's profile, their top
// matches across every open job, and "Why do I fit?" notes. Tables: see USERS_SCHEMA_SQL.
import { cleanProfile, dealBreaker, nearbyFamilies, scoreJob, titleWords, type MatchJob } from "../ai-match";
import { FAMILIES } from "../constants";
import type { EmploymentType, Job, Level, Profile, WorkSetting } from "../types";
import { AiCreditError, AiLimitError, explainFit, readResume, type FitNote, type ResumeReading } from "./ai";
import { readyDb } from "./db";
import { getJobsByIds } from "./jobs";
import { embedProfile, simStrength, toVec, userTaste } from "./embed";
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
  avoid_skills: string[] | null;
  home_state: string | null;
  relocate: boolean | null;
  titles: string[] | null;
}

export const fromRow = (r: ProfileRow): Profile => ({
  resumeName: r.resume_name,
  roles: r.roles,
  titles: r.titles ?? [],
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
  avoidSkills: r.avoid_skills ?? [],
  homeState: r.home_state ?? "",
  relocate: !!r.relocate,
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
    await tx`insert into user_profiles (user_id, resume_name, roles, level, years, skills, setting, min_pay, needs_visa, no_clearance, no_contract, daily_email, summary, avoid_skills, home_state, relocate, titles)
      values (${userId}, ${p.resumeName}, ${p.roles}, ${p.level}, ${p.years}, ${p.skills}, ${p.setting}, ${p.minPay}, ${p.needsVisa}, ${p.noClearance}, ${p.noContract}, ${p.dailyEmail}, ${p.summary}, ${p.avoidSkills}, ${p.homeState}, ${p.relocate}, ${p.titles})
      on conflict (user_id) do update set resume_name = excluded.resume_name, roles = excluded.roles, level = excluded.level, years = excluded.years,
        skills = excluded.skills, setting = excluded.setting, min_pay = excluded.min_pay, needs_visa = excluded.needs_visa,
        no_clearance = excluded.no_clearance, no_contract = excluded.no_contract, daily_email = excluded.daily_email,
        summary = excluded.summary, avoid_skills = excluded.avoid_skills, home_state = excluded.home_state, relocate = excluded.relocate,
        titles = excluded.titles, updated_at = now()`;
    // Old "Why do I fit?" answers were about the old profile.
    await tx`delete from user_fit_notes where user_id = ${userId}`;
  });
  await embedProfile(userId, p);
  return p;
}

export async function deleteProfile(userId: string) {
  await ensureUserTables();
  const sql = await readyDb();
  await sql`delete from user_profiles where user_id = ${userId}`;
  await sql`delete from user_fit_notes where user_id = ${userId}`;
  await sql`delete from user_job_feedback where user_id = ${userId}`;
  await sql`delete from user_embed where user_id = ${userId}`.catch(() => undefined);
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
    if (e instanceof AiCreditError) return { ok: false, status: 503, error: e.message };
    const msg = e instanceof Error ? e.message : String(e);
    console.error("resume read failed", msg);
    if (msg.includes("ANTHROPIC_API_KEY")) {
      return { ok: false, status: 503, error: "Resume reading isn't switched on for this site yet. Fill in the next step yourself for now." };
    }
    return { ok: false, status: 502, error: "We couldn't read that resume just now. Try again, or fill in the next step yourself." };
  }
}

/* ---------- top matches ---------- */

/** The same posting listed on two boards (same title, place and pay) shows once. */
function sameJobKey(title: string, j: MatchJob): string {
  return [title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), j.location.toLowerCase(), j.pay?.[0] ?? "", j.pay?.[1] ?? ""].join("|");
}
function firstOfEach<T>(key: (x: T) => string) {
  const seen = new Set<string>();
  return (x: T) => (seen.has(key(x)) ? false : (seen.add(key(x)), true));
}

interface ScoreRow {
  id: string;
  title: string;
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
  us_states: string[] | null;
}

const toMatchJob = (r: ScoreRow): MatchJob => ({
  title: r.title,
  family: r.family,
  level: r.level,
  yoe: r.yoe || (r.ai_years != null ? `${r.ai_years}+ yrs` : ""),
  setting: r.setting,
  location: r.location,
  states: r.us_states ?? undefined,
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
  /** Jobs whose work is very close to theirs (embeddings): shown as "Close to your work". */
  close: number[];
  /** Jobs they said "More like this" to. */
  liked: number[];
}

/** Extra order points for a job whose title matches one they want (on top of the role points in the %). */
const TITLE_BOOST = 8;

/** How much meaning-based closeness can lift a job in the order, on top of its match %. */
const SIM_BOOST = 15;
/** Fresh jobs rank higher (order only, the % is unchanged): full boost up to 3 days old, none by 21 days. */
const FRESH_BOOST = 10;
const freshness = (postedMs: number, now = Date.now()) => Math.max(0, Math.min(1, 1 - ((now - postedMs) / 86_400_000 - 3) / 18));
/** Matches older than this aren't shown: most good roles get their interviews from the first few weeks of applicants. */
const MAX_MATCH_AGE_DAYS = 30;

/**
 * The person's best matches among open jobs posted in the last 30 days. Deal-breakers and jobs
 * they marked "Not for me" are left out.
 *
 * Which jobs get scored: with embeddings (VOYAGE_API_KEY + pgvector) the 2,000 jobs closest to
 * their taste (profile pulled toward likes, away from dislikes) across every live job, plus the
 * newest 800 that have no embedding yet. Without, the newest 5,000 of the roles they want.
 * Order: match % plus up to 15 points for closeness, newest first on ties.
 */
export async function topMatches(
  p: Profile,
  opts: { limit?: number; minScore?: number; hidden?: string[]; firstSeen?: { after: Date; before: Date }; userId?: string } = {},
): Promise<TopMatches> {
  const sql = await readyDb();
  const fams = nearbyFamilies(p.roles);
  // Which jobs to look at: the roles they want, plus any job whose title has the words of a title
  // they want ("Java Developer" finds Java jobs filed under any role). Plain words only, for ILIKE.
  const titleConds = (p.titles ?? [])
    .map((t) => titleWords(t).filter((w) => /^[a-z0-9]{2,}$/.test(w) && w !== "engineer" && w !== "software"))
    .filter((ws) => ws.length)
    .map((ws) => ws.map((w) => sql`j.title ilike ${"%" + w + "%"}`).reduce((a, b) => sql`${a} and ${b}`));
  const wanted = fams.length
    ? [titleConds.reduce((a, b) => sql`${a} or ${b}`, sql`j.family = any(${fams}::text[])`)]
    : [];
  const conds = [sql`j.closed_at is null`, sql`j.duplicate_of is null`, sql`not j.ai_not_tech`, sql`c.active`, sql`j.posted_at > now() - interval '30 days'`];
  // Must-haves are hard filters here too (see mustHaveMisses), so the rows read are ones that can match.
  if (p.setting === "Remote") conds.push(sql`j.setting = 'Remote'`);
  if (p.minPay) conds.push(sql`(j.pay_max is null or j.pay_max >= ${p.minPay})`);
  if (p.needsVisa) conds.push(sql`j.visa_sponsorship is distinct from 'no'`);
  if (p.noClearance) conds.push(sql`not j.clearance_required`);
  if (p.noContract) conds.push(sql`coalesce(j.employment_type, 'full_time') not in ('contract', 'temporary')`);
  if (opts.hidden?.length) conds.push(sql`not (c.slug = any(${opts.hidden}::text[]))`);
  conds.push(sql`j.posted_at > now() - make_interval(days => ${MAX_MATCH_AGE_DAYS})`);
  if (opts.userId) conds.push(sql`not exists (select 1 from user_job_feedback f where f.user_id = ${opts.userId} and f.job_id = j.id and f.verdict = 'dislike')`);
  if (opts.firstSeen) {
    conds.push(sql`j.first_seen_at >= ${opts.firstSeen.after} and j.first_seen_at < ${opts.firstSeen.before}`);
    conds.push(sql`j.posted_at > ${opts.firstSeen.before}::timestamptz - interval '14 days'`);
  }
  const and = (xs: typeof conds) => xs.reduce((a, b) => sql`${a} and ${b}`);
  const cols = sql`j.id, j.title, j.family, j.level, j.yoe, j.setting, j.location, j.us_states, j.pay_min, j.pay_max, j.skills_must, j.skills_nice,
      j.visa_sponsorship, j.employment_type, j.clearance_required, j.posted_at,
      a.skills_must as ai_must, a.skills_nice as ai_nice, a.years_min as ai_years`;

  const taste = opts.userId ? await userTaste(opts.userId).catch(() => null) : null;
  let rows: (ScoreRow & { sim?: number | null })[];
  if (taste) {
    // Closeness finds good jobs outside the exact roles asked for, so the role filter is left to the score.
    const t = toVec(taste);
    const [near, fresh] = await Promise.all([
      sql<(ScoreRow & { sim: number })[]>`
        select ${cols}, 1 - (e.embedding <=> ${t}::vector) as sim
        from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id join job_embed e on e.job_id = j.id
        where ${and(conds)}
        order by e.embedding <=> ${t}::vector limit 2000`,
      sql<ScoreRow[]>`
        select ${cols}
        from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id
        where ${and([...conds, ...wanted.map((w) => sql`(${w})`), sql`not exists (select 1 from job_embed e where e.job_id = j.id)`])}
        order by j.posted_at desc limit 800`,
    ]);
    rows = [...near, ...fresh];
  } else {
    rows = await sql<ScoreRow[]>`
      select ${cols}
      from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id
      where ${and([...conds, ...wanted.map((w) => sql`(${w})`)])}
      order by j.posted_at desc limit 5000`;
  }

  const scored = rows
    .map((r) => ({ id: Number(r.id), title: r.title, job: toMatchJob(r), posted: r.posted_at.getTime(), sim: r.sim == null ? null : simStrength(Number(r.sim)) }))
    .filter((x) => !dealBreaker(x.job, p))
    .map((x) => {
      const m = scoreJob(x.job, p);
      const score = m.score;
      // Unknown closeness (no embedding yet) counts as middling, so new jobs aren't buried.
      return { ...x, score, rank: score + TITLE_BOOST * (m.titleMatch ?? 0) + SIM_BOOST * (x.sim ?? (taste ? 0.4 : 0)) + FRESH_BOOST * freshness(x.posted) };
    })
    .filter((x) => x.score >= (opts.minScore ?? 0))
    .sort((a, b) => b.rank - a.rank || b.posted - a.posted)
    .filter(firstOfEach((x) => sameJobKey(x.title, x.job)))
    .slice(0, opts.limit ?? 50);

  const byId = new Map((await getJobsByIds(scored.map((x) => x.id))).map((j) => [j.id, j]));
  const jobs = scored.map((x) => byId.get(x.id)).filter((j): j is Job => !!j);
  const liked = opts.userId
    ? (await sql<{ job_id: string }[]>`select job_id from user_job_feedback where user_id = ${opts.userId} and verdict = 'like' and job_id = any(${scored.map((x) => x.id)}::bigint[])`).map((r) => Number(r.job_id))
    : [];
  return {
    jobs,
    scores: Object.fromEntries(scored.map((x) => [x.id, x.score])),
    close: scored.filter((x) => (x.sim ?? 0) >= 0.6).map((x) => x.id),
    liked,
  };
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
    if (e instanceof AiCreditError) return { ok: false, status: 503, error: e.message };
    console.error("fit note failed", e instanceof Error ? e.message : e);
    return { ok: false, status: 502, error: "The AI couldn't answer just now. Try again in a minute." };
  }
}
