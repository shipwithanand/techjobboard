// Read side: what the site shows. Only open, verified, non-duplicate jobs.
// Falls back to the sample data when DATABASE_URL is not set.
import { emptyFilters, levelsForYoe, matches, splitQuery, titlePhraseRegex, YOE_BUCKETS } from "../filters";
import { FEATURES } from "../features";
import { mixCompanies } from "../mix";
import { SAMPLE } from "../sample-data";
import type { Ats, Company, EmploymentType, Filters, Job, Level, Stage, WorkSetting } from "../types";
import { SEED_COMPANIES, seedDomain } from "./companies";
import { hasDb, readyDb } from "./db";
import { isStateCode } from "../us-states";
import { statesFor } from "./us-states";

export type SortKey = "new" | "pay";

export interface SearchParams {
  filters: Filters;
  hidden: string[];
  sort: SortKey;
  limit: number;
  offset: number;
  /** Alert emails: only jobs we first saw in [after, before). */
  firstSeen?: { after: Date; before: Date };
}

export interface SearchResult {
  jobs: Job[];
  total: number;
  companies: number;
  source: "db" | "sample";
}

const ATS_LABEL: Record<string, Ats> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workable: "Workable", smartrecruiters: "SmartRecruiters", workday: "Workday", gem: "Gem", rippling: "Rippling", recruitee: "Recruitee", icims: "iCIMS", eightfold: "Eightfold", amazon: "Amazon", oracle: "Oracle", bamboohr: "BambooHR", jobvite: "Jobvite", careersite: "Career site" };
const H = 3_600_000;
const SEED_SLUGS = new Set(SEED_COMPANIES.map((c) => c.slug));

export interface Row {
  id: string;
  title: string;
  family: string;
  level: string;
  yoe: string;
  setting: string;
  location: string;
  pay_min: number | null;
  pay_max: number | null;
  skills_must: string[];
  skills_nice: string[];
  on_call: boolean;
  visa_sponsorship: "yes" | "no" | null;
  employment_type: EmploymentType | null;
  clearance_required: boolean;
  responsibilities: string[];
  requirements: string[];
  description: string;
  apply_url: string;
  posting_url: string | null;
  posted_at: Date;
  closed_at: Date | null;
  slug: string;
  company_name: string;
  color: string | null;
  stage: string | null;
  industry: string | null;
  size: string | null;
  ats: string;
  domain: string | null;
  open_jobs: number;
  last_ok_at: Date | null;
  reposts: number;
  /** What the AI read from the posting (AI matching only); null until it has read it. */
  ai_must?: string[] | null;
  ai_nice?: string[] | null;
  ai_years?: number | null;
  us_states?: string[] | null;
  /** What the AI read for every visitor (FEATURES.aiFacts); null until it has read the job. */
  ai?: AiFacts | null;
}

interface AiFacts {
  summary: string[] | null;
  visa: "yes" | "no" | null;
  clearance: boolean | null;
  pay_min: number | null;
  pay_max: number | null;
  level: string | null;
}

/**
 * With FEATURES.aiFacts on, filters use the AI's reading where the rules found nothing:
 * visa, clearance and pay the rules missed, and the AI's level (from years and scope) over the
 * title's. Off: the plain columns, exactly as before.
 */
const F = FEATURES.aiFacts
  ? {
      from: "jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id",
      visa: "coalesce(j.visa_sponsorship, a.visa)",
      clearance: "(j.clearance_required or coalesce(a.clearance, false))",
      payMax: "coalesce(j.pay_max, a.pay_max)",
      level: "coalesce(a.level, j.level)",
    }
  : { from: "jobs j join companies c on c.id = j.company_id", visa: "j.visa_sponsorship", clearance: "j.clearance_required", payMax: "j.pay_max", level: "j.level" };

/** "About Acme: Acme's mission is ..." reads as the company, not the role. */
export function isCompanyBlurb(sentence: string, company: string): boolean {
  const first = company.toLowerCase().split(/[\s,]+/)[0] ?? "";
  const s = sentence.toLowerCase();
  return (
    /^(about (us|the (company|team|role))?|who we are|our (mission|story|company)|at [\w.&' -]{2,40},? we\b|we are (a|an|the)\b|founded in)/.test(s) ||
    /\bmission\b|\bwe('re| are) (building|on a)|\bleading provider\b|\bheadquartered\b/.test(s) ||
    (first.length >= 3 && (s.startsWith(`about ${first}`) || new RegExp(`^${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[^.]{0,40}\\b(is|are) (a|an|the)\\b`).test(s)))
  );
}

function summaryOf(r: Row): string[] {
  if (r.responsibilities.length) return r.responsibilities.slice(0, 4);
  // No bullet lists: use the first couple of sentences that look like the role.
  return roleSentences(r.description, r.company_name).slice(0, 2);
}

/**
 * Whole sentences from a description, for the summary when a posting has no bullet lists. Splits
 * at sentence ends (never mid-word), drops an ALL-CAPS heading run together with the next sentence
 * ("ESSENTIAL TASKS & DUTIES According to..."), and keeps sentences of 40+ characters that
 * start like a sentence and aren't about the company (long ones cut at a word).
 */
export function roleSentences(description: string, company: string): string[] {
  return description
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((x) => x.trim().replace(/^(?:[A-Z&][A-Z&/,'-]*\s+){2,}(?=[A-Z][a-z])/, ""))
    .filter((x) => x.length >= 40 && /^[A-Z0-9"'(]/.test(x) && /[.!?]$/.test(x))
    .filter((x) => !isCompanyBlurb(x, company))
    // A very long sentence is cut at a word, never mid-word.
    .map((x) => (x.length <= 300 ? x : `${x.slice(0, 300).replace(/[\s,;:]+\S*$/, "")}…`));
}

export function toJob(r: Row, now = Date.now()): Job {
  const company: Company = {
    id: r.slug,
    name: r.company_name,
    color: r.color ?? "#ced4da",
    stage: (r.stage as Stage) ?? null,
    size: r.size,
    industry: r.industry,
    ats: ATS_LABEL[r.ats] ?? "Greenhouse",
    openRoles: r.open_jobs,
    // Starter companies have a known website even before the collector has saved it.
    domain: r.domain ?? (SEED_SLUGS.has(r.slug) ? seedDomain(r.slug) : null),
  };
  const verified = r.closed_at ?? r.last_ok_at;
  return {
    id: Number(r.id),
    companyId: r.slug,
    company,
    title: r.title,
    family: r.family,
    level: (r.ai?.level ?? r.level) as Level,
    yoe: r.yoe || (r.ai_years != null ? `${r.ai_years}+ yrs` : ""),
    setting: r.setting as WorkSetting,
    location: r.location,
    ...(r.us_states?.length ? { states: r.us_states } : {}),
    pay: r.pay_min != null && r.pay_max != null ? [r.pay_min, r.pay_max] : r.ai?.pay_min != null && r.ai.pay_max != null ? [r.ai.pay_min, r.ai.pay_max] : null,
    postedHoursAgo: Math.max(0, Math.floor((now - r.posted_at.getTime()) / H)),
    checkedMinutesAgo: verified ? Math.max(0, Math.floor((now - verified.getTime()) / 60_000)) : 0,
    closed: !!r.closed_at,
    reposts: r.reposts ?? 0,
    // With AI matching or AI job facts on, the skills the AI read replace the keyword-matched ones once it has read the job.
    mustHave: r.ai_must?.length ? r.ai_must : r.skills_must,
    niceToHave: r.ai_must?.length ? r.ai_nice ?? [] : r.skills_nice,
    onCall: r.on_call,
    visa: r.visa_sponsorship ?? r.ai?.visa ?? null,
    employmentType: r.employment_type,
    clearance: r.clearance_required || !!r.ai?.clearance,
    summary: summaryOf(r),
    ...(r.ai?.summary?.length ? { aiSummary: r.ai.summary } : {}),
    wants: r.requirements.slice(0, 5),
    applyUrl: r.apply_url,
    postingUrl: r.posting_url && r.posting_url !== r.apply_url ? r.posting_url : undefined,
  };
}

/**
 * Times this role was taken down and put up again: closed rows with the same title + location
 * that closed within a day of a same-key row first appearing. Roles a company has open as several
 * reqs at once (Capital One, Perplexity) count as 0: req churn there is not a repost.
 */
const REPOSTS_SQL = `(case when exists (select 1 from jobs d where d.company_id = j.company_id and d.dedupe_key = j.dedupe_key and d.closed_at is null and d.id <> j.id) then 0
  else (select count(*)::int from jobs r where r.company_id = j.company_id and r.dedupe_key = j.dedupe_key and r.closed_at is not null and r.id <> j.id
    and exists (select 1 from jobs s where s.company_id = r.company_id and s.dedupe_key = r.dedupe_key and s.id <> r.id
      and s.first_seen_at between r.closed_at - interval '1 day' and r.closed_at + interval '1 day')) end)`;

export const COLUMNS = `j.id, j.title, j.family, j.level, j.yoe, j.setting, j.location, j.pay_min, j.pay_max, j.skills_must, j.skills_nice,
  j.on_call, j.visa_sponsorship, j.employment_type, j.clearance_required, j.responsibilities, j.requirements, left(j.description, 1200) as description, j.apply_url, j.posting_url, j.posted_at, j.closed_at,
  c.slug, c.name as company_name, c.color, c.stage, c.industry, c.size, c.ats, c.domain, c.open_jobs, c.last_ok_at,
  ${REPOSTS_SQL} as reposts${FEATURES.aiMatch || FEATURES.aiFacts ? `,
  (select a.skills_must from job_ai a where a.job_id = j.id) as ai_must,
  (select a.skills_nice from job_ai a where a.job_id = j.id) as ai_nice,
  (select a.years_min from job_ai a where a.job_id = j.id) as ai_years` : ""}${FEATURES.aiMatch ? `,
  j.us_states` : ""}${FEATURES.aiFacts ? `,
  (select json_build_object('summary', a.summary, 'visa', a.visa, 'clearance', a.clearance, 'pay_min', a.pay_min, 'pay_max', a.pay_max, 'level', a.level)
     from job_ai a where a.job_id = j.id and a.role_type is not null) as ai` : ""}`;

export async function searchJobs(p: SearchParams): Promise<SearchResult> {
  const f = { ...emptyFilters(), ...p.filters };
  if (!hasDb()) return searchSample(f, p);
  const sql = await readyDb();

  // A query that is exactly a company name means "jobs at that company".
  let companyIds: number[] | null = null;
  // "Quoted text" must appear in the job title as whole words; the rest is full-text search.
  const { phrases, words: q } = splitQuery(f.q.trim());
  if (q && !phrases.length) {
    const hits = await sql<{ id: number }[]>`select id from companies where lower(name) = lower(${q}) or slug = lower(${q.replace(/\s+/g, "")})`;
    if (hits.length) companyIds = hits.map((h) => h.id);
  }

  const conds = [
    sql`j.closed_at is null`,
    sql`j.duplicate_of is null`,
    sql`not j.ai_not_tech`,
    sql`c.active`,
  ];
  if (f.postedWithinHours) conds.push(sql`j.posted_at > now() - ${f.postedWithinHours} * interval '1 hour'`);
  if (companyIds) conds.push(sql`j.company_id = any(${companyIds}::int[])`);
  else if (q) conds.push(sql`j.search @@ websearch_to_tsquery('english', ${q})`);
  for (const p of phrases) conds.push(sql`j.title ~* ${titlePhraseRegex(p)}`);
  if (Array.isArray(f.companies) && f.companies.length) conds.push(sql`c.slug = any(${f.companies.map(String)}::text[])`);
  if (f.families.length) conds.push(sql`j.family = any(${f.families}::text[])`);
  if (f.level) conds.push(sql`${sql.unsafe(F.level)} = ${f.level}`);
  // Near me: jobs in the state. With Remote picked too, remote jobs count as well ("jobs I can do from here").
  const state = isStateCode(f.state) ? f.state : "";
  if (state && f.setting === "Remote") conds.push(sql`(j.us_states @> ${[state]}::text[] or j.setting = 'Remote')`);
  else {
    if (state) conds.push(sql`j.us_states @> ${[state]}::text[]`);
    if (f.setting) conds.push(sql`j.setting = ${f.setting}`);
  }
  if (f.stages.length) conds.push(sql`c.stage = any(${f.stages}::text[])`);
  if (f.include.length) conds.push(sql`j.skills @> ${f.include}::text[]`);
  if (f.exclude.length) conds.push(sql`not (j.skills && ${f.exclude}::text[])`);
  if (f.minPay) conds.push(sql`${sql.unsafe(F.payMax)} >= ${f.minPay}`);
  if (f.visa === "yes") conds.push(sql`${sql.unsafe(F.visa)} = 'yes'`);
  if (f.visa === "open") conds.push(sql`${sql.unsafe(F.visa)} is distinct from 'no'`);
  if (f.types.length) conds.push(sql`coalesce(j.employment_type, 'full_time') = any(${f.types}::text[])`);
  if (f.noClearance) conds.push(sql`not ${sql.unsafe(F.clearance)}`);
  // Saved alerts come back from the database, so only trust known groups.
  const yoe = Array.isArray(f.yoe) ? YOE_BUCKETS.filter((b) => f.yoe.includes(b.id)) : [];
  if (yoe.length) {
    // jobs.yoe is a label like "3–5 yrs" or "5+ yrs"; the leading number is the minimum asked for.
    const min = sql`substring(j.yoe from '^[0-9]+')::int`;
    const stated = yoe.map((b) => sql`${min} between ${b.min} and ${b.max}`).reduce((a, b) => sql`${a} or ${b}`);
    const levels = levelsForYoe(yoe.map((b) => b.id));
    conds.push(
      f.yoeStated || !levels.length
        ? sql`(${stated})`
        : sql`(${stated} or (j.yoe = '' and ${sql.unsafe(F.level)} = any(${levels}::text[])))`,
    );
  }
  if (p.hidden.length) conds.push(sql`not (c.slug = any(${p.hidden}::text[]))`);
  if (p.firstSeen) {
    conds.push(sql`j.first_seen_at >= ${p.firstSeen.after} and j.first_seen_at < ${p.firstSeen.before}`);
    // A board we just added brings its old postings too; those aren't news.
    conds.push(sql`j.posted_at > ${p.firstSeen.before}::timestamptz - interval '14 days'`);
  }
  const where = conds.reduce((a, b) => sql`${a} and ${b}`);
  // Newest first, but companies take turns within each day (see lib/mix.ts): rank each job
  // within its company and UTC day, then sort by day, that rank, and time. The page is picked
  // from the light id list first, so the heavy columns are only read for the rows we return.
  const day = sql`(j.posted_at at time zone 'UTC')::date`;
  const page =
    p.sort === "pay"
      ? sql`select j.id, row_number() over (order by ${sql.unsafe(F.payMax)} desc nulls last, j.posted_at desc, j.id desc) as pos
            from ${sql.unsafe(F.from)} where ${where}
            order by pos limit ${p.limit} offset ${p.offset}`
      : sql`select id, row_number() over (order by d desc, turn, posted_at desc, id desc) as pos from (
              select j.id, j.posted_at, ${day} as d,
                     row_number() over (partition by ${day}, j.company_id order by j.posted_at desc, j.id desc) as turn
              from ${sql.unsafe(F.from)} where ${where}) t
            order by pos limit ${p.limit} offset ${p.offset}`;

  const [rows, [counts]] = await Promise.all([
    p.limit > 0
      ? sql<Row[]>`with pg as (${page}) select ${sql.unsafe(COLUMNS)} from pg join jobs j on j.id = pg.id join companies c on c.id = j.company_id order by pg.pos`
      : Promise.resolve([] as Row[]),
    sql<{ total: number; companies: number }[]>`select count(*)::int as total, count(distinct j.company_id)::int as companies from ${sql.unsafe(F.from)} where ${where}`,
  ]);
  const now = Date.now();
  return { jobs: rows.map((r) => toJob(r, now)), total: counts.total, companies: counts.companies, source: "db" };
}

function searchSample(f: Filters, p: SearchParams): SearchResult {
  const state = isStateCode(f.state) ? f.state : "";
  const orRemote = !!state && f.setting === "Remote";
  const all = SAMPLE.filter(
    (j) => matches(j, orRemote ? { ...f, setting: "" } : f, p.hidden) && (!state || statesFor([j.location]).includes(state) || (orRemote && j.setting === "Remote")),
  );
  const now = Date.now();
  const sorted =
    p.sort === "pay"
      ? all.sort((a, b) => (b.pay?.[1] ?? 0) - (a.pay?.[1] ?? 0))
      : mixCompanies(all, (j) => j.companyId, (j) => now - j.postedHoursAgo * H);
  return { jobs: sorted.slice(p.offset, p.offset + p.limit), total: all.length, companies: new Set(all.map((j) => j.companyId)).size, source: "sample" };
}

/** Jobs by id, open or closed (for the tracker). */
export async function getJobsByIds(ids: number[]): Promise<Job[]> {
  if (!ids.length) return [];
  if (!hasDb()) return SAMPLE.filter((j) => ids.includes(j.id));
  const sql = await readyDb();
  const rows = await sql<Row[]>`select ${sql.unsafe(COLUMNS)} from jobs j join companies c on c.id = j.company_id where j.id = any(${ids}::bigint[])`;
  return rows.map((r) => toJob(r));
}

export interface Stats {
  openJobs: number;
  /** Open jobs posted in the last 24 hours (same rule as the "Posted today" search chip). */
  newToday: number;
  companies: number;
  lastRunAt: string | null;
  source: "db" | "sample";
}

export async function getStats(): Promise<Stats> {
  if (!hasDb()) return { openJobs: SAMPLE.length, newToday: SAMPLE.filter((j) => !j.closed && j.postedHoursAgo <= 24).length, companies: new Set(SAMPLE.map((j) => j.companyId)).size, lastRunAt: null, source: "sample" };
  const sql = await readyDb();
  try {
    const [s] = await sql<{ open_jobs: number; new_today: number; companies: number; last_run: Date | null }[]>`
      select (select count(*)::int from jobs j join companies c on c.id = j.company_id where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active) as open_jobs,
             (select count(*)::int from jobs j join companies c on c.id = j.company_id where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active
                and j.posted_at > now() - interval '24 hours') as new_today,
             (select count(*)::int from companies where active and open_jobs > 0) as companies,
             (select max(finished_at) from collect_runs) as last_run`;
    return { openJobs: s.open_jobs, newToday: s.new_today, companies: s.companies, lastRunAt: s.last_run?.toISOString() ?? null, source: "db" };
  } catch (e) {
    // Tables don't exist until the first collector run.
    if ((e as { code?: string }).code === "42P01") return { openJobs: 0, newToday: 0, companies: 0, lastRunAt: null, source: "db" };
    throw e;
  }
}

/** Newest jobs for the home page. */
/** Newest jobs. withPay = only jobs that list pay (minPay 1 drops rows with no pay). */
export async function latestJobs(n: number, withPay = false): Promise<Job[]> {
  try {
    return (await searchJobs({ filters: { ...emptyFilters(), postedWithinHours: 720, minPay: withPay ? 1 : 0 }, hidden: [], sort: "new", limit: n, offset: 0 })).jobs;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [];
    throw e;
  }
}

export interface JobPage {
  job: Job;
  /** Open on the company's board right now (and the company is still collected). */
  open: boolean;
  /**
   * Open and shown on the site: not a duplicate of another posting and not judged non-tech by the AI.
   * Only these pages get JobPosting markup and are indexed (the sitemap lists the same set), so Google
   * never sees two listings for one job.
   */
  listed: boolean;
  description: string;
  responsibilities: string[];
  requirements: string[];
  locations: string[];
  postedAt: Date;
  updatedAt: Date;
  domain: string | null;
}

/** One job for its public page, open or recently closed. null = never existed or already deleted. */
export async function getJobPage(id: number): Promise<JobPage | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!hasDb()) {
    const job = SAMPLE.find((j) => j.id === id);
    if (!job) return null;
    const now = new Date();
    return { job, open: !job.closed, listed: !job.closed, description: job.summary.join("\n"), responsibilities: job.summary, requirements: [], locations: [job.location], postedAt: new Date(now.getTime() - job.postedHoursAgo * H), updatedAt: now, domain: job.company.domain ?? null };
  }
  const sql = await readyDb();
  const rows = await sql<(Row & { full_description: string; locations: string[]; updated_at: Date; company_active: boolean; hidden: boolean })[]>`
    select ${sql.unsafe(COLUMNS)}, j.description as full_description, j.locations, j.updated_at, c.active as company_active,
      (j.duplicate_of is not null or j.ai_not_tech) as hidden
    from jobs j join companies c on c.id = j.company_id where j.id = ${id}`;
  const r = rows[0];
  if (!r) return null;
  const job = toJob(r);
  const open = !r.closed_at && r.company_active;
  if (!open) job.closed = true;
  return {
    job,
    open,
    listed: open && !r.hidden,
    description: r.full_description,
    responsibilities: r.responsibilities,
    requirements: r.requirements,
    locations: r.locations,
    postedAt: r.posted_at,
    updatedAt: r.updated_at,
    domain: job.company.domain ?? null,
  };
}

/** Other open jobs to link from a job page: same company first, then the same kind of role. */
export async function relatedJobs(job: Job, n = 6): Promise<Job[]> {
  if (!hasDb()) return SAMPLE.filter((j) => j.id !== job.id && !j.closed && (j.companyId === job.companyId || j.family === job.family)).slice(0, n);
  const sql = await readyDb();
  const rows = await sql<Row[]>`
    select ${sql.unsafe(COLUMNS)} from jobs j join companies c on c.id = j.company_id
    where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active and j.id <> ${job.id}
      and (c.slug = ${job.companyId} or j.family = ${job.family})
    order by (c.slug = ${job.companyId}) desc, j.posted_at desc limit ${n}`;
  const now = Date.now();
  return rows.map((r) => toJob(r, now));
}

/** Every open job, for sitemap.xml. */
export async function sitemapJobs(): Promise<{ id: number; title: string; company: string; updatedAt: Date }[]> {
  if (!hasDb()) return SAMPLE.filter((j) => !j.closed).map((j) => ({ id: j.id, title: j.title, company: j.company.name, updatedAt: new Date() }));
  const sql = await readyDb();
  try {
    const rows = await sql<{ id: string; title: string; company: string; updated_at: Date }[]>`
      select j.id, j.title, c.name as company, j.updated_at from jobs j join companies c on c.id = j.company_id
      where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active order by j.posted_at desc limit 45000`;
    return rows.map((r) => ({ id: Number(r.id), title: r.title, company: r.company, updatedAt: r.updated_at }));
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [];
    throw e;
  }
}
