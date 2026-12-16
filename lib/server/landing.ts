// Data for the landing pages in lib/landing.ts: how many open jobs each page has, and one page's jobs.
import { allLandings, CITIES, LEVELS, MIN_JOBS, SUBJECTS, type Landing } from "../landing";
import { FEATURES } from "../features";
import { SAMPLE } from "../sample-data";
import type { Job } from "../types";
import { landingList } from "../mix";
import { hasDb, readyDb } from "./db";
import { COLUMNS, toJob, type Row } from "./jobs";

const SKILLS = SUBJECTS.flatMap((s) => (s.kind === "skill" ? [s.skill] : []));
const OPEN = `j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active`;
// A job's level as search filters read it (lib/server/jobs.ts): the AI's reading first when AI facts are on,
// so a landing page and its "See all jobs" search agree.
const LEVEL = FEATURES.aiFacts ? `coalesce((select a.level from job_ai a where a.job_id = j.id), j.level)` : `j.level`;
const LEVEL_SLUG = new Map(LEVELS.map((x) => [x.level as string, x.slug]));

// Postgres word edges (\m \M) as JavaScript ones, for the sample data.
const jsRe = (re: string) => new RegExp(re.replace(/\\[mM]/g, "\\b"), "i");

/** Open jobs per landing page slug. Every page in allLandings() has an entry (0 when none). */
async function countAll(): Promise<Map<string, number>> {
  const counts = new Map<string, number>(allLandings().map((l) => [l.slug, 0]));
  // Adds n to a page and to its "any level" twin. Pages that don't exist (skill + level + city) are skipped.
  const add = (subject: string, remote: boolean, city: string | null, level: string | null, n: number) => {
    const lv = level ? LEVEL_SLUG.get(level) : undefined;
    for (const l of lv ? [null, lv] : [null]) {
      const slug = `${remote ? "remote-" : ""}${l ? `${l}-` : ""}${subject}-jobs${city ? `-in-${city}` : ""}`;
      if (counts.has(slug)) counts.set(slug, (counts.get(slug) ?? 0) + n);
    }
  };
  const famSlug = new Map(SUBJECTS.flatMap((s) => (s.kind === "family" ? [[s.family, s.slug] as const] : [])));
  const skillSlug = new Map(SUBJECTS.flatMap((s) => (s.kind === "skill" ? [[s.skill, s.slug] as const] : [])));

  if (!hasDb()) {
    for (const j of SAMPLE.filter((x) => !x.closed)) {
      const remote = j.setting === "Remote";
      const subjects = ["tech", famSlug.get(j.family), ...[...j.mustHave, ...j.niceToHave].map((s) => skillSlug.get(s))].filter((x): x is string => !!x);
      const cities = CITIES.filter((ci) => jsRe(ci.re).test(j.location)).map((ci) => ci.slug);
      for (const s of new Set(subjects)) {
        add(s, false, null, j.level, 1);
        if (remote) add(s, true, null, j.level, 1);
        for (const ci of cities) add(s, false, ci, j.level, 1);
      }
    }
    return counts;
  }

  const sql = await readyDb();
  const open = sql`select j.id, j.family, j.setting = 'Remote' as remote, j.skills, j.locations, ${sql.unsafe(LEVEL)} as level
    from jobs j join companies c on c.id = j.company_id where ${sql.unsafe(OPEN)}`;
  const cities = sql`select * from unnest(${CITIES.map((x) => x.slug)}::text[], ${CITIES.map((x) => x.re)}::text[]) as ci(slug, re)`;
  // City matching (a regex per city over every location) is the slow part, so it runs once and feeds both counts.
  // City + skill pages have no level version, so that count isn't split by level.
  const [byFamily, bySkill, byCityAll] = await Promise.all([
    sql<{ family: string; remote: boolean; level: string | null; n: number }[]>`with o as (${open})
      select family, remote, level, count(*)::int as n from o group by family, remote, level`,
    sql<{ skill: string; remote: boolean; level: string | null; n: number }[]>`with o as (${open})
      select s as skill, remote, level, count(*)::int as n from o cross join unnest(o.skills) s where s = any(${SKILLS}::text[]) group by s, remote, level`,
    sql<{ city: string; family: string | null; skill: string | null; level: string | null; n: number }[]>`with o as (${open}), ci as (${cities}),
      oc as materialized (select ci.slug as city, o.family, o.skills, o.level from o join ci on exists (select 1 from unnest(o.locations) l where l ~* ci.re))
      select city, family, null::text as skill, level, count(*)::int as n from oc group by city, family, level
      union all
      select city, null, s, null, count(*)::int from oc cross join unnest(oc.skills) s where s = any(${SKILLS}::text[]) group by city, s`,
  ]);
  const byCity = byCityAll.filter((r) => r.family !== null) as { city: string; family: string; level: string | null; n: number }[];
  const byCitySkill = byCityAll.filter((r) => r.skill !== null) as { city: string; skill: string; n: number }[];
  for (const r of byFamily) {
    const f = famSlug.get(r.family);
    add("tech", false, null, r.level, r.n);
    if (r.remote) add("tech", true, null, r.level, r.n);
    if (f) {
      add(f, false, null, r.level, r.n);
      if (r.remote) add(f, true, null, r.level, r.n);
    }
  }
  for (const r of bySkill) {
    const s = skillSlug.get(r.skill);
    if (!s) continue;
    add(s, false, null, r.level, r.n);
    if (r.remote) add(s, true, null, r.level, r.n);
  }
  for (const r of byCity) {
    add("tech", false, r.city, r.level, r.n);
    const f = famSlug.get(r.family);
    if (f) add(f, false, r.city, r.level, r.n);
  }
  for (const r of byCitySkill) {
    const s = skillSlug.get(r.skill);
    if (s) add(s, false, r.city, null, r.n);
  }
  return counts;
}

// One count per server instance for up to 30 minutes: the collector runs every 3 hours by day, and the
// sitemap, every landing page and every job page's links read it.
let cached: { at: number; counts: Promise<Map<string, number>> } | null = null;
export function landingCounts(): Promise<Map<string, number>> {
  if (!cached || Date.now() - cached.at > 30 * 60_000) {
    const counts = countAll().catch((e) => {
      cached = null;
      if ((e as { code?: string }).code === "42P01") return new Map<string, number>();
      throw e;
    });
    cached = { at: Date.now(), counts };
  }
  return cached.counts;
}

/** Landing pages with enough jobs to show and index, biggest first. */
export async function liveLandings(): Promise<(Landing & { jobs: number })[]> {
  const counts = await landingCounts();
  return allLandings()
    .map((l) => ({ ...l, jobs: counts.get(l.slug) ?? 0 }))
    .filter((l) => l.jobs >= MIN_JOBS)
    .sort((a, b) => b.jobs - a.jobs);
}

export interface LandingData {
  jobs: Job[];
  total: number;
  companies: number;
  /** Biggest employers on this page. */
  top: { slug: string; name: string; jobs: number }[];
  /** Middle of posted pay ranges, in $k a year; null with fewer than 5 jobs that list pay. */
  medianPay: number | null;
  paid: number;
  remote: number;
  newThisWeek: number;
}

export const LANDING_SHOWN = 60;

export async function landingData(l: Landing): Promise<LandingData> {
  if (!hasDb()) {
    const hit = SAMPLE.filter(
      (j) =>
        !j.closed &&
        (l.subject.kind !== "family" || j.family === l.subject.family) &&
        (l.subject.kind !== "skill" || [...j.mustHave, ...j.niceToHave].includes(l.subject.skill)) &&
        (!l.remote || j.setting === "Remote") &&
        (!l.city || jsRe(l.city.re).test(j.location)) &&
        (!l.level || j.level === l.level.level),
    );
    const by = new Map<string, { slug: string; name: string; jobs: number }>();
    for (const j of hit) by.set(j.companyId, { slug: j.companyId, name: j.company.name, jobs: (by.get(j.companyId)?.jobs ?? 0) + 1 });
    const mids = hit.flatMap((j) => (j.pay ? [(j.pay[0] + j.pay[1]) / 2] : [])).sort((a, b) => a - b);
    return {
      jobs: landingList(hit, (j) => j.companyId, (j) => j.title, (j) => -j.postedHoursAgo * 3_600_000).slice(0, LANDING_SHOWN),
      total: hit.length,
      companies: by.size,
      top: [...by.values()].sort((a, b) => b.jobs - a.jobs).slice(0, 8),
      medianPay: mids.length >= 5 ? Math.round(mids[Math.floor(mids.length / 2)]) : null,
      paid: mids.length,
      remote: hit.filter((j) => j.setting === "Remote").length,
      newThisWeek: hit.filter((j) => j.postedHoursAgo <= 168).length,
    };
  }

  const sql = await readyDb();
  const conds = [sql.unsafe(OPEN)];
  if (l.subject.kind === "family") conds.push(sql`j.family = ${l.subject.family}`);
  if (l.subject.kind === "skill") conds.push(sql`j.skills @> ${[l.subject.skill]}::text[]`);
  if (l.remote) conds.push(sql`j.setting = 'Remote'`);
  if (l.city) conds.push(sql`exists (select 1 from unnest(j.locations) loc where loc ~* ${l.city.re})`);
  if (l.level) conds.push(sql`${sql.unsafe(LEVEL)} = ${l.level.level}`);
  const where = conds.reduce((a, b) => sql`${a} and ${b}`);

  const [rows, [s], top] = await Promise.all([
    // One row per company + title (a role posted once per city shows once), and companies take
    // turns within each day, as in search (lib/mix.ts).
    sql<Row[]>`with one as (
        select j.id, j.company_id, j.posted_at,
          row_number() over (partition by j.company_id, lower(j.title) order by j.posted_at desc, j.id desc) as copy
        from jobs j join companies c on c.id = j.company_id where ${where}),
      t as (select id, posted_at, (posted_at at time zone 'UTC')::date as d,
          row_number() over (partition by (posted_at at time zone 'UTC')::date, company_id order by posted_at desc, id desc) as turn
        from one where copy = 1),
      pg as (select id, row_number() over (order by d desc, turn, posted_at desc, id desc) as pos from t order by pos limit ${LANDING_SHOWN})
      select ${sql.unsafe(COLUMNS)} from pg join jobs j on j.id = pg.id join companies c on c.id = j.company_id order by pg.pos`,
    sql<{ total: number; companies: number; median: number | null; paid: number; remote: number; week: number }[]>`
      select count(*)::int as total, count(distinct j.company_id)::int as companies,
        percentile_cont(0.5) within group (order by (j.pay_min + j.pay_max) / 2.0) filter (where j.pay_min is not null and j.pay_max is not null) as median,
        count(*) filter (where j.pay_min is not null and j.pay_max is not null)::int as paid,
        count(*) filter (where j.setting = 'Remote')::int as remote,
        count(*) filter (where j.posted_at > now() - interval '7 days')::int as week
      from jobs j join companies c on c.id = j.company_id where ${where}`,
    sql<{ slug: string; name: string; jobs: number }[]>`select c.slug, c.name, count(*)::int as jobs
      from jobs j join companies c on c.id = j.company_id where ${where} group by c.slug, c.name order by jobs desc, c.name limit 8`,
  ]);
  const now = Date.now();
  return {
    jobs: rows.map((r) => toJob(r, now)),
    total: s.total,
    companies: s.companies,
    top,
    medianPay: s.paid >= 5 && s.median != null ? Math.round(Number(s.median)) : null,
    paid: s.paid,
    remote: s.remote,
    newThisWeek: s.week,
  };
}

/** Live landing pages a job belongs to, for "Related searches" on its page: role, role + city, remote, skills. */
export async function jobLandings(job: Job, locations: string[]): Promise<(Landing & { jobs: number })[]> {
  const live = await liveLandings();
  const skills = new Set(job.mustHave.concat(job.niceToHave));
  const cities = new Set(CITIES.filter((ci) => locations.concat(job.location).some((loc) => jsRe(ci.re).test(loc))).map((ci) => ci.slug));
  const mine = (l: Landing) =>
    l.subject.kind === "all" ||
    (l.subject.kind === "family" && l.subject.family === job.family) ||
    (l.subject.kind === "skill" && skills.has(l.subject.skill));
  const fits = live.filter(
    (l) =>
      mine(l) &&
      (l.remote ? job.setting === "Remote" : true) &&
      (l.city ? cities.has(l.city.slug) : true) &&
      (l.level ? l.level.level === job.level : true),
  );
  // Most specific first (a city, remote or level page), then by size; keep it short.
  const score = (l: Landing) => (l.city || l.remote || l.level ? 0 : 1) + (l.subject.kind === "all" ? 1 : 0);
  return fits.sort((a, b) => score(a) - score(b) || b.jobs - a.jobs).slice(0, 10);
}
