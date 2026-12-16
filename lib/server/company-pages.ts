// Read side for /companies and /companies/[slug]: only active companies with open jobs.
import { companyStats, trendFrom, type CompanyJob, type CompanyStats, type Trend } from "../company-stats";
import { SAMPLE } from "../sample-data";
import type { Company } from "../types";
import { hasDb, readyDb } from "./db";
import { COLUMNS, toJob, type Row } from "./jobs";

export interface CompanyListItem {
  slug: string;
  name: string;
  color: string;
  domain: string | null;
  industry: string | null;
  open: number;
  remote: number;
  visa: number;
  /** Hours since their newest open job was posted. */
  newestHoursAgo: number;
}

export interface CompanyPage {
  /** Database id (0 for sample data), for the company profile. */
  companyId: number;
  company: Company;
  jobs: CompanyJob[];
  stats: CompanyStats;
  trend: Trend | null;
  updatedAt: Date;
}

const H = 3_600_000;
const MAX_JOBS = 600;
const missingTable = (e: unknown) => (e as { code?: string }).code === "42P01";

export async function listCompanies(): Promise<CompanyListItem[]> {
  if (!hasDb()) return sampleList();
  const sql = await readyDb();
  try {
    const rows = await sql<{ slug: string; name: string; color: string | null; domain: string | null; industry: string | null; open: number; remote: number; visa: number; newest: Date }[]>`
      select c.slug, c.name, c.color, c.domain, c.industry,
        count(*)::int as open,
        count(*) filter (where j.setting = 'Remote')::int as remote,
        count(*) filter (where j.visa_sponsorship = 'yes')::int as visa,
        max(j.posted_at) as newest
      from jobs j join companies c on c.id = j.company_id
      where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active
      group by c.id
      order by open desc, c.name`;
    const now = Date.now();
    return rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      color: r.color ?? "#ced4da",
      domain: r.domain,
      industry: r.industry,
      open: r.open,
      remote: r.remote,
      visa: r.visa,
      newestHoursAgo: Math.max(0, Math.floor((now - r.newest.getTime()) / H)),
    }));
  } catch (e) {
    if (missingTable(e)) return [];
    throw e;
  }
}

/** A company with at least one open job, or null. */
export async function getCompanyPage(slug: string): Promise<CompanyPage | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  if (!hasDb()) return samplePage(slug);
  const sql = await readyDb();
  const rows = await sql<(Row & { locations: string[]; updated_at: Date; company_id: number })[]>`
    select ${sql.unsafe(COLUMNS)}, j.locations, j.updated_at, c.id as company_id
    from jobs j join companies c on c.id = j.company_id
    where c.slug = ${slug} and c.active and j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech
    order by j.posted_at desc, j.id desc limit ${MAX_JOBS}`;
  if (!rows.length) return null;
  const now = Date.now();
  const jobs = rows.map((r) => ({ ...toJob(r, now), locations: r.locations }));
  const stats = companyStats(jobs);
  const snaps = await sql<{ day: Date; open_jobs: number }[]>`
    select day, open_jobs from company_daily where company_id = ${rows[0].company_id} and day >= current_date - 45 order by day`.catch(() => []);
  return {
    companyId: rows[0].company_id,
    company: { ...jobs[0].company, openRoles: jobs.length },
    jobs,
    stats,
    trend: trendFrom(snaps.map((s) => ({ day: new Date(s.day), open: s.open_jobs })), jobs.length, now),
    updatedAt: rows.reduce((d, r) => (r.updated_at > d ? r.updated_at : d), rows[0].updated_at),
  };
}

/** Every company with open jobs, for sitemap.xml. */
export async function sitemapCompanies(): Promise<{ slug: string; updatedAt: Date }[]> {
  if (!hasDb()) return sampleList().map((c) => ({ slug: c.slug, updatedAt: new Date() }));
  const sql = await readyDb();
  try {
    const rows = await sql<{ slug: string; updated: Date }[]>`
      select c.slug, max(j.updated_at) as updated from jobs j join companies c on c.id = j.company_id
      where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active group by c.slug`;
    return rows.map((r) => ({ slug: r.slug, updatedAt: r.updated }));
  } catch (e) {
    if (missingTable(e)) return [];
    throw e;
  }
}

// Sample data (no DATABASE_URL), so the pages work locally.
function sampleOpen(slug?: string) {
  return SAMPLE.filter((j) => !j.closed && (!slug || j.companyId === slug)).sort((a, b) => a.postedHoursAgo - b.postedHoursAgo);
}

function sampleList(): CompanyListItem[] {
  const by = new Map<string, CompanyListItem>();
  for (const j of sampleOpen()) {
    const c = by.get(j.companyId) ?? { slug: j.companyId, name: j.company.name, color: j.company.color, domain: j.company.domain ?? null, industry: j.company.industry, open: 0, remote: 0, visa: 0, newestHoursAgo: j.postedHoursAgo };
    c.open++;
    if (j.setting === "Remote") c.remote++;
    if (j.visa === "yes") c.visa++;
    by.set(j.companyId, c);
  }
  return [...by.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

function samplePage(slug: string): CompanyPage | null {
  const open = sampleOpen(slug);
  if (!open.length) return null;
  const jobs = open.map((j) => ({ ...j, locations: [j.location] }));
  return { companyId: 0, company: { ...jobs[0].company, openRoles: jobs.length }, jobs, stats: companyStats(jobs), trend: null, updatedAt: new Date() };
}

/** A few numbers about a company for the card on its job pages. */
export interface CompanyGlance {
  open: number;
  new30: number;
  remote: number;
  visaYes: number;
}

export async function companyGlance(slug: string): Promise<CompanyGlance | null> {
  if (!hasDb()) {
    const open = sampleOpen(slug);
    if (!open.length) return null;
    return { open: open.length, new30: open.filter((j) => j.postedHoursAgo < 720).length, remote: open.filter((j) => j.setting === "Remote").length, visaYes: open.filter((j) => j.visa === "yes").length };
  }
  const sql = await readyDb();
  const [r] = await sql<CompanyGlance[]>`
    select count(*)::int as open,
      count(*) filter (where j.posted_at > now() - interval '30 days')::int as "new30",
      count(*) filter (where j.setting = 'Remote')::int as remote,
      count(*) filter (where j.visa_sponsorship = 'yes')::int as "visaYes"
    from jobs j join companies c on c.id = j.company_id
    where c.slug = ${slug} and c.active and j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech`;
  return r && r.open > 0 ? r : null;
}

/** The companies with the most open jobs, for the home page's "straight from" row. Cheap: reads the companies table only. */
export async function topCompanies(n: number): Promise<{ slug: string; name: string; color: string; domain: string | null; open: number }[]> {
  if (!hasDb()) return sampleList().slice(0, n).map(({ slug, name, color, domain, open }) => ({ slug, name, color, domain, open }));
  const sql = await readyDb();
  try {
    const rows = await sql<{ slug: string; name: string; color: string | null; domain: string | null; open_jobs: number }[]>`
      select slug, name, color, domain, open_jobs from companies
      where active and open_jobs > 0
      order by (domain is not null) desc, open_jobs desc, name
      limit ${n}`;
    return rows.map((r) => ({ slug: r.slug, name: r.name, color: r.color ?? "#ced4da", domain: r.domain, open: r.open_jobs }));
  } catch (e) {
    if (missingTable(e)) return [];
    throw e;
  }
}
