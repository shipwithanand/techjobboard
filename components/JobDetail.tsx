"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ago, checkedAgo, payRange, typeLabel } from "@/lib/filters";
import { FEATURES } from "@/lib/features";
import { jobPath } from "@/lib/job-url";
import { useStore } from "@/lib/store";
import { track } from "@/lib/track";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { MatchBadge } from "./MatchBadge";
import { MatchBreakdown, MatchPrompt } from "./MatchBreakdown";
import { TrustLine } from "./TrustLine";

/** A job's details: in the search page's side sheet (with onClose), or on its own page at /jobs/[slug]. */
export function JobDetail({ job, onClose }: { job: Job; onClose?: () => void }) {
  const { saved, toggleSave, markApplied, hideCompany, showToast, matchFor, profile, profileReady, user, filters, setFilters } = useStore();
  const id = job.id;
  const co = job.company;
  const st = saved[id];
  const m = matchFor(job);
  const companySearch = `/search?company=${encodeURIComponent(co.id)}`;
  // In search's side sheet, narrow the current search to this company (other filters kept).
  // On a job page, open search for all of this company's jobs.
  const companyLink = (children: ReactNode, className: string) =>
    onClose ? (
      <button className={className} onClick={() => { setFilters({ ...filters, companies: [co.id] }); onClose(); }}>{children}</button>
    ) : (
      <Link href={companySearch} className={className}>{children}</Link>
    );
  const about = [co.stage, co.size && `${co.size} people`, co.industry].filter(Boolean).join(" · ");

  return (
    <>
      {onClose && <button className="x" onClick={onClose} aria-label="Close">×</button>}
      <div className="sh">
        <CompanyLogo company={co} big />
        <div>
          <b>{co.openRoles > 0 ? companyLink(co.name, "co-link") : co.name}</b>
          {about && <div className="c">{about}</div>}
        </div>
      </div>
      <div className="dt-row">
        {onClose ? <h2 className="dt">{job.title}</h2> : <h1 className="dt">{job.title}</h1>}
        {m && <MatchBadge score={m.score} size="lg" />}
      </div>
      {FEATURES.trustLine ? (
        <div className="f"><TrustLine job={job} ats={co.ats} /></div>
      ) : (
      <div className="f">
        <span className="dot" />
        {job.closed ? `Closed: gone from ${co.ats} ${checkedAgo(job.checkedMinutesAgo)}` : `Verified live on ${co.ats} ${checkedAgo(job.checkedMinutesAgo)}`} · posted {ago(job.postedHoursAgo)}
      </div>
      )}

      <div className="acts">
        <a
          href={job.closed ? job.postingUrl ?? job.applyUrl : job.applyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={job.closed ? "btn" : "btn p"}
          onClick={(e) => {
            if (job.applyUrl === "#") e.preventDefault();
            if (!job.closed) {
              markApplied(id);
              track("apply", { jobId: id, company: co.id });
            }
          }}
        >
          {job.closed ? "See the original posting ↗" : <>Apply on {co.name}&apos;s site ↗</>}
        </a>
        <button className={`btn ${st ? "on" : ""}`} onClick={() => toggleSave(id)} aria-pressed={!!st}>
          {st ? `♥ ${st.stage}` : "♡ Save"}
        </button>
      </div>

      <div className="facts">
        <div><small>Pay</small><b>{payRange(job.pay)}</b></div>
        <div><small>Level</small><b>{job.level}{job.yoe ? ` · ${job.yoe}` : ""}</b></div>
        <div><small>Where</small><b>{job.location}{job.setting === "Remote" ? "" : ` · ${job.setting}`}</b></div>
        <div><small>Visa sponsorship</small><b>{job.visa === "yes" ? "Sponsors" : job.visa === "no" ? "No sponsorship" : "Not stated"}</b></div>
        <div><small>Job type</small><b>{job.employmentType ? typeLabel(job.employmentType) : "Not stated"}{job.clearance ? " · Clearance required" : ""}</b></div>
      </div>

      {job.mustHave.length + job.niceToHave.length > 0 && <section className="box">
        <h3>Skills</h3>
        <div className="sk">
          {job.mustHave.map((s) => <span key={s} className="req">{s} · must</span>)}
          {job.niceToHave.map((s) => <span key={s}>{s} · nice</span>)}
        </div>
      </section>}

      {FEATURES.aiMatch && (m && profile ? <MatchBreakdown m={m} jobId={job.id} resumeName={profile.resumeName} /> : profileReady && <MatchPrompt signedIn={!!user} />)}

      {job.summary.length > 0 && <section className="box">
        <h3>What you&apos;d do</h3>
        <ul>{job.summary.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="hint" style={{ margin: "8px 0 0" }}>
          From the posting.{" "}
          {!onClose ? (
            <>The full description is below.</>
          ) : job.postingUrl ? (
            <a className="lnk" style={{ padding: 0 }} href={job.postingUrl} target="_blank" rel="noopener noreferrer">Read the full posting ↗</a>
          ) : (
            <>The full description is on the company&apos;s site.</>
          )}
        </p>
      </section>}

      <section className="box">
        <h3>About {co.name}</h3>
        <div className="c">{[about, `${co.openRoles} open tech role${co.openRoles === 1 ? "" : "s"} here`].filter(Boolean).join(" · ")}</div>
        {co.openRoles > 0 && (
          <div className="co-more">
            {companyLink(<>See all {co.openRoles} {co.name} jobs →</>, "lnk")}
            <Link href={`/companies/${co.id}`} className="lnk">Pay and locations</Link>
          </div>
        )}
      </section>

      <div className="acts">
        {/* Hiding filters search results, so it only belongs in the search page's side sheet. */}
        {onClose && (
          <button
            className="btn sm"
            onClick={() => {
              hideCompany(co.id);
              onClose();
              showToast(`Hidden ${co.name}. Undo in Alerts.`);
            }}
          >
            Hide {co.name}
          </button>
        )}
        {onClose && job.id > 0 && <Link href={jobPath(job)} className="btn sm">Open job page</Link>}
        <button className="btn sm" onClick={() => { track("report", { jobId: id, company: co.id }); showToast("Thanks for the report. Closed jobs drop off at the next check, within about 2 hours."); }}>
          Report closed or fake
        </button>
      </div>
    </>
  );
}
