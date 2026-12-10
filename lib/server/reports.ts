// "Report this job": store reports, rate limit them, hide jobs many people flag,
// and re-check a job against its ATS feed right away when it's reported as closed.
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { REPORT_NOTE_MAX, type ReportReason } from "../report-reasons";
import { collectCompany, type CompanyRow } from "./collector";
import { readyDb } from "./db";

/** Different people (by hashed IP) who must report a job before the site hides it. */
export const HIDE_AFTER = Number(process.env.REPORT_HIDE_AFTER ?? 3);
/** Reports one person can send per hour and per day. */
const PER_HOUR = 10;
const PER_DAY = 30;
/** A company fetched this recently isn't fetched again for a report. */
const RECHECK_GAP_MINUTES = 10;
/** SmartRecruiters needs hundreds of requests per board: too slow to run inside a click. */
const NO_INSTANT_RECHECK = new Set(["smartrecruiters"]);

export type ReportStatus =
  | "received" // stored
  | "duplicate" // this person already reported this job
  | "closed" // re-checked: gone from the company's board, now marked closed
  | "still_listed" // re-checked: the company still lists it
  | "hidden" // enough reports: the site no longer shows it
  | "rate_limited"
  | "not_found";

/** Salted so the stored value can't be turned back into an IP. */
export function reporterId(ip: string): string {
  const salt = process.env.REPORT_SALT ?? process.env.CRON_SECRET ?? "tjb";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

export interface ReportInput {
  jobId: number;
  reason: ReportReason;
  note: string | null;
  reporter: string;
}

export interface ReportOutcome {
  status: ReportStatus;
  /** Re-check still running when we answered (it finishes in the background). */
  recheck?: Promise<unknown>;
}

export async function createReport(input: ReportInput, sql?: postgres.Sql): Promise<ReportOutcome> {
  sql ??= await readyDb();
  const [limits] = await sql<{ hour: number; day: number }[]>`
    select count(*) filter (where created_at > now() - interval '1 hour')::int as hour, count(*)::int as day
    from job_reports where reporter = ${input.reporter} and created_at > now() - interval '1 day'`;
  if (limits.hour >= PER_HOUR || limits.day >= PER_DAY) return { status: "rate_limited" };

  const [job] = await sql<{ id: string; company_id: number; closed_at: Date | null; hidden_at: Date | null }[]>`
    select id, company_id, closed_at, hidden_at from jobs where id = ${input.jobId}`;
  if (!job) return { status: "not_found" };

  const note = input.note?.trim().slice(0, REPORT_NOTE_MAX) || null;
  const inserted = await sql`
    insert into job_reports (job_id, reason, note, reporter) values (${input.jobId}, ${input.reason}, ${note}, ${input.reporter})
    on conflict (job_id, reporter) do nothing returning id`;
  if (!inserted.length) return { status: "duplicate" };

  if (job.closed_at) {
    await sql`update job_reports set outcome = 'closed' where id = ${inserted[0].id} and reason = 'expired'`;
    return { status: "closed" };
  }
  if (await hideIfReported(sql, input.jobId)) return { status: "hidden" };
  if (input.reason !== "expired") return { status: "received" };
  return { status: "received", recheck: recheckJob(sql, input.jobId, job.company_id) };
}

/** Hide the job once HIDE_AFTER different people have reported it. Returns true if it is hidden now. */
export async function hideIfReported(sql: postgres.Sql, jobId: number): Promise<boolean> {
  // A "closed" report the re-check proved right doesn't count: the job is closed already.
  const out = await sql`
    update jobs set hidden_at = now()
    where id = ${jobId} and hidden_at is null and closed_at is null
      and (select count(distinct reporter) from job_reports where job_id = ${jobId} and outcome is distinct from 'closed') >= ${HIDE_AFTER}
    returning id`;
  return out.length > 0;
}

/**
 * Fetch the job's company board now, the same way the collector does, so a closed job
 * drops off in seconds instead of at the next run. Resolves to the reports' outcome.
 */
export async function recheckJob(
  sql: postgres.Sql,
  jobId: number,
  companyId: number,
  fetcher?: Parameters<typeof collectCompany>[3],
): Promise<"closed" | "still_listed" | "not_checked"> {
  // Claim the company so a burst of reports (or a collector run) fetches it once.
  const [c] = await sql<CompanyRow[]>`
    update companies set last_checked_at = now()
    where id = ${companyId} and active and not (ats = any(${[...NO_INSTANT_RECHECK]}::text[]))
      and (last_checked_at is null or last_checked_at < now() - ${RECHECK_GAP_MINUTES}::int * interval '1 minute')
    returning id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source`;
  let outcome: "closed" | "still_listed" | "not_checked" = "not_checked";
  if (c) {
    const r = await collectCompany(c, null, sql, fetcher);
    if (r.ok && !r.warning) {
      const [j] = await sql<{ closed: boolean }[]>`select closed_at is not null as closed from jobs where id = ${jobId}`;
      outcome = j?.closed ? "closed" : "still_listed";
    }
  }
  await sql`update job_reports set outcome = ${outcome} where job_id = ${jobId} and reason = 'expired' and outcome is null`;
  if (outcome === "still_listed") await hideIfReported(sql, jobId);
  return outcome;
}

export interface ReportStats {
  byReason: { reason: string; week: number; total: number }[];
  hidden: number;
  closedByReports: number;
  recent: { created_at: Date; job_id: string; title: string; company: string; reason: string; outcome: string | null; reports: number; hidden: boolean; closed: boolean }[];
}

export async function getReportStats(sql: postgres.Sql): Promise<ReportStats> {
  const [byReason, [hidden], [closedBy], recent] = await Promise.all([
    sql`select reason, count(*) filter (where created_at > now() - interval '7 days')::int as week, count(*)::int as total
        from job_reports group by 1 order by 3 desc`,
    sql`select count(*)::int as n from jobs where hidden_at is not null and closed_at is null`,
    sql`select count(distinct job_id)::int as n from job_reports where outcome = 'closed'`,
    // Latest report per job, newest first. Notes aren't shown here: the page is public.
    sql`select distinct on (r.job_id) r.created_at, r.job_id, j.title, c.name as company, r.reason, r.outcome,
          (select count(*)::int from job_reports x where x.job_id = r.job_id) as reports,
          j.hidden_at is not null as hidden, j.closed_at is not null as closed
        from job_reports r join jobs j on j.id = r.job_id join companies c on c.id = j.company_id
        where r.created_at > now() - interval '14 days'
        order by r.job_id, r.created_at desc`,
  ]);
  const sorted = (recent as unknown as ReportStats["recent"]).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 25);
  return { byReason: byReason as unknown as ReportStats["byReason"], hidden: hidden.n, closedByReports: closedBy.n, recent: sorted };
}
