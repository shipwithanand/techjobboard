// Run-health numbers for the /status page.
import { hasDb, readyDb } from "./db";
import { getReportStats, type ReportStats } from "./reports";

export interface Health {
  runs: { id: number; trigger: string; started_at: Date; finished_at: Date | null; companies_ok: number; companies_failed: number; jobs_seen: number; jobs_new: number; jobs_closed: number; remaining: number }[];
  failing: { slug: string; name: string; ats: string; board: string; active: boolean; consecutive_failures: number; last_error: string | null; last_ok_at: Date | null }[];
  drops: { slug: string; name: string; before: number; after: number }[];
  stale: number;
  totals: { companies: number; active: number; open_jobs: number };
  tiers: { tier: string; companies: number; jobs: number }[];
  candidates: { status: string; n: number }[];
  candidateErrors: { ats: string; err: string; n: number }[];
  dbMb: number;
  reports: ReportStats;
}

export async function getHealth(): Promise<Health | null> {
  if (!hasDb()) return null;
  const sql = await readyDb();
  try {
    const [runs, failing, drops, [stale], [totals], tiers, candidates, candidateErrors, [size], reports] = await Promise.all([
      sql`select id, trigger, started_at, finished_at, companies_ok, companies_failed, jobs_seen, jobs_new, jobs_closed, remaining
          from collect_runs order by id desc limit 15`,
      sql`select slug, name, ats, board, active, consecutive_failures, last_error, last_ok_at from companies
          where (consecutive_failures > 0 or not active or last_error is not null) and not (source = 'discovered' and not active and consecutive_failures = 0) order by active desc, consecutive_failures desc, slug`,
      // Tech jobs fell by half or more between a company's last two good checks.
      sql`select c.slug, c.name, x.before, x.after from (
            select company_id, tech_jobs as after, lag(tech_jobs) over (partition by company_id order by checked_at) as before,
                   row_number() over (partition by company_id order by checked_at desc) as rn
            from company_checks where ok) x
          join companies c on c.id = x.company_id
          where x.rn = 1 and x.before >= 10 and x.after <= x.before / 2 order by x.before - x.after desc limit 20`,
      sql`select count(*)::int as n from companies where active and (last_ok_at is null or last_ok_at < now() - interval '6 hours')`,
      sql`select count(*)::int as companies, count(*) filter (where active)::int as active, coalesce(sum(open_jobs) filter (where active), 0)::int as open_jobs from companies`,
      sql`select coalesce(tier, 'not checked') as tier, count(*)::int as companies, coalesce(sum(open_jobs), 0)::int as jobs
          from companies where active group by 1 order by 1`,
      sql`select status, count(*)::int as n from board_candidates group by 1 order by 2 desc`,
      // Why candidate boards failed, grouped (numbers stripped so "HTTP 429" and "HTTP 503" stay apart but ids merge).
      sql`select ats, regexp_replace(left(coalesce(last_error, '?'), 80), '[0-9]{5,}', '#', 'g') as err, count(*)::int as n
          from board_candidates where status = 'error' group by 1, 2 order by 3 desc limit 10`,
      sql`select round(pg_database_size(current_database()) / 1048576.0)::int as mb`,
      getReportStats(sql),
    ]);
    return { runs, failing, drops, stale: stale.n, totals, tiers, candidates, candidateErrors, dbMb: size.mb, reports } as unknown as Health;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return { runs: [], failing: [], drops: [], stale: 0, totals: { companies: 0, active: 0, open_jobs: 0 }, tiers: [], candidates: [], candidateErrors: [], dbMb: 0, reports: { byReason: [], hidden: 0, closedByReports: 0, recent: [] } };
    throw e;
  }
}
