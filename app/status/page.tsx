import type { Metadata } from "next";
import { REPORT_REASONS } from "@/lib/report-reasons";
import { getHealth } from "@/lib/server/health";
import { HIDE_AFTER } from "@/lib/server/reports";

export const metadata: Metadata = { title: "Collector status · TechJobBoard", robots: { index: false } };
export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? new Date(d).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "never");
const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;
const OUTCOME: Record<string, string> = { closed: "gone from ATS, closed", still_listed: "still listed on ATS", not_checked: "not re-checked" };
const mins = (a: Date, b: Date | null) => (b ? `${Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000))} s` : "running");

export default async function StatusPage() {
  const h = await getHealth();
  if (!h) {
    return (
      <section className="view">
        <h2>Collector status</h2>
        <p className="c">No database connected. Set DATABASE_URL to start collecting jobs; the site is showing sample data.</p>
      </section>
    );
  }
  return (
    <section className="view status">
      <h2>Collector status</h2>
      <p className="sub">
        {h.totals.open_jobs.toLocaleString()} open tech jobs from {h.totals.active} active companies ({h.totals.companies} registered).{" "}
        {h.stale > 0 ? <b>{h.stale} companies haven&apos;t had a good check in 6 hours.</b> : "Every active company was checked in the last 6 hours."}
      </p>

      <div className="box">
        <h3>Companies and discovery</h3>
        <p className="c">
          Database {h.dbMb} MB of 1,024 MB. Check frequency by tier: hot (20+ US tech jobs) every run, warm (3-19) twice a day, cold (under 3) weekly.
        </p>
        <table>
          <thead><tr><th>Tier</th><th>Companies</th><th>Open jobs</th></tr></thead>
          <tbody>
            {h.tiers.map((t) => <tr key={t.tier}><td>{t.tier}</td><td>{t.companies}</td><td>{t.jobs}</td></tr>)}
          </tbody>
        </table>
        <p className="c">
          Candidate boards:{" "}
          {h.candidates.length ? h.candidates.map((c) => `${c.n.toLocaleString()} ${c.status.replace("_", " ")}`).join(" · ") : "none yet (run Discover companies)"}
        </p>
        {h.candidateErrors.length > 0 && (
          <table>
            <thead><tr><th>ATS</th><th>Why candidate boards failed (retried daily)</th><th>Boards</th></tr></thead>
            <tbody>
              {h.candidateErrors.map((e) => <tr key={e.ats + e.err}><td>{e.ats}</td><td>{e.err}</td><td>{e.n}</td></tr>)}
            </tbody>
          </table>
        )}
      </div>

      <div className="box">
        <h3>Job reports</h3>
        <p className="c">
          {h.reports.byReason.length
            ? h.reports.byReason.map((r) => `${reasonLabel(r.reason)}: ${r.week} this week (${r.total} total)`).join(" · ")
            : "No reports yet."}
        </p>
        <p className="c">
          {h.reports.closedByReports} job{h.reports.closedByReports === 1 ? "" : "s"} closed after a report and an instant ATS re-check.{" "}
          {h.reports.hidden} open job{h.reports.hidden === 1 ? "" : "s"} hidden after {HIDE_AFTER}+ people reported {h.reports.hidden === 1 ? "it" : "them"}.
        </p>
        {h.reports.recent.length > 0 && (
          <table>
            <thead><tr><th>Last report</th><th>Job</th><th>Reason</th><th>Re-check</th><th>Reports</th><th>State</th></tr></thead>
            <tbody>
              {h.reports.recent.map((r) => (
                <tr key={r.job_id}>
                  <td>{fmt(r.created_at)}</td><td>{r.company}: {r.title} (#{r.job_id})</td><td>{reasonLabel(r.reason)}</td>
                  <td>{r.outcome ? OUTCOME[r.outcome] ?? r.outcome : ""}</td><td>{r.reports}</td>
                  <td className={r.hidden ? "bad" : ""}>{r.closed ? "closed" : r.hidden ? "hidden" : "live"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="box">
        <h3>Recent runs</h3>
        <table>
          <thead><tr><th>Started</th><th>Trigger</th><th>Took</th><th>OK</th><th>Failed</th><th>Tech jobs seen</th><th>New</th><th>Closed</th><th>Left over</th></tr></thead>
          <tbody>
            {h.runs.map((r) => (
              <tr key={r.id}>
                <td>{fmt(r.started_at)}</td><td>{r.trigger}</td><td>{mins(r.started_at, r.finished_at)}</td>
                <td>{r.companies_ok}</td><td className={r.companies_failed ? "bad" : ""}>{r.companies_failed}</td>
                <td>{r.jobs_seen}</td><td>{r.jobs_new}</td><td>{r.jobs_closed}</td><td>{r.remaining}</td>
              </tr>
            ))}
            {!h.runs.length && <tr><td colSpan={9}>No runs yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="box">
        <h3>Sudden drops (half or more of a company&apos;s jobs gone in one check)</h3>
        {h.drops.length ? (
          <ul>{h.drops.map((d) => <li key={d.slug}>{d.name}: {d.before} → {d.after}</li>)}</ul>
        ) : <p className="c">None.</p>}
      </div>

      <div className="box">
        <h3>Failing or switched-off boards</h3>
        <table>
          <thead><tr><th>Company</th><th>Board</th><th>State</th><th>Fails in a row</th><th>Last good check</th><th>Last error</th></tr></thead>
          <tbody>
            {h.failing.map((c) => (
              <tr key={c.slug}>
                <td>{c.name}</td><td>{c.ats}/{c.board}</td><td className={c.active ? "" : "bad"}>{c.active ? "retrying" : "off"}</td>
                <td>{c.consecutive_failures}</td><td>{fmt(c.last_ok_at)}</td><td>{c.last_error}</td>
              </tr>
            ))}
            {!h.failing.length && <tr><td colSpan={6}>All boards healthy.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
