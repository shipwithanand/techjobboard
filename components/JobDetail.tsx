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
import { matchWord } from "@/lib/ai-match";
import { MatchBreakdown, MatchPrompt } from "./MatchBreakdown";
import { TailorButton } from "./TailorButton";
import { TrustLine } from "./TrustLine";

/** Parts only the job's own page has; the search page's side sheet leaves them out. */
export interface JobPageParts {
  /** The full description, already laid out. */
  description?: ReactNode;
  /** Extra boxes under the apply card (company card, related searches). */
  aside?: ReactNode;
  /** Under the main column (more jobs like this). */
  below?: ReactNode;
}

/**
 * A job's details, laid out like job sites do: title and key facts as one row of tags, then what
 * you'd do and what they want, with Apply always in reach. Two places use it: the search page's
 * side sheet (with onClose) and the job's own page at /jobs/[slug] (with page).
 * Never name the hiring system in here: say "the company's site".
 */
export function JobDetail({ job, onClose, page }: { job: Job; onClose?: () => void; page?: JobPageParts }) {
  const { saved, toggleSave, markApplied, hideCompany, showToast, matchFor, profile, profileReady, user, filters, setFilters } = useStore();
  const id = job.id;
  const co = job.company;
  const st = saved[id];
  const m = matchFor(job);
  const inSheet = !!onClose;
  const site = `${co.name}'s site`;
  const companySearch = `/search?company=${encodeURIComponent(co.id)}`;
  // In search's side sheet, narrow the current search to this company (other filters kept).
  // On a job page, open search for all of this company's jobs.
  const companyLink = (children: ReactNode, className: string) =>
    inSheet ? (
      <button type="button" className={className} onClick={() => { setFilters({ ...filters, companies: [co.id] }); onClose(); }}>{children}</button>
    ) : (
      <Link href={companySearch} className={className}>{children}</Link>
    );

  const applyHref = job.closed ? job.postingUrl ?? job.applyUrl : job.applyUrl;
  const apply = (className: string) => (
    <a
      href={applyHref}
      target="_blank"
      rel="noopener noreferrer"
      className={`${className} ${job.closed ? "" : "p"}`}
      onClick={(e) => {
        if (job.applyUrl === "#") e.preventDefault();
        if (!job.closed) {
          markApplied(id);
          track("apply", { jobId: id, company: co.id });
        }
      }}
    >
      {job.closed ? <>See the original<span className="on-site">{"\u00a0posting"}</span>{"\u00a0↗"}</> : <>Apply<span className="on-site">{`\u00a0on ${site}`}</span>{"\u00a0↗"}</>}
    </a>
  );
  const save = (className: string, short = false) => (
    <button type="button" className={`${className} ${st ? "on" : ""}`} onClick={() => toggleSave(id)} aria-pressed={!!st} aria-label={short ? (st ? "Saved" : "Save job") : undefined}>
      {st ? (short ? "♥" : `♥ ${st.stage}`) : short ? "♡" : "♡ Save"}
    </button>
  );
  const report = () => {
    track("report", { jobId: id, company: co.id });
    showToast("Thanks for the report. Closed jobs drop off at the next check, within about 2 hours.");
  };
  const share = async () => {
    const url = window.location.origin + jobPath(job);
    try {
      if (navigator.share) await navigator.share({ title: `${job.title} at ${co.name}`, url });
      else {
        await navigator.clipboard.writeText(url);
        showToast("Link copied");
      }
    } catch {
      /* closed the share menu */
    }
  };

  const where = job.setting === "Remote" ? (/remote/i.test(job.location) ? job.location : `Remote · ${job.location}`) : job.location;
  const head = (
    <header className="jd-head">
      <div className="jd-id">
        {inSheet ? (
          <div className="jd-top">
            {companyLink(<><CompanyLogo company={co} /><span>{co.name}</span></>, "jd-co")}
            <button className="x" onClick={onClose} aria-label="Close">×</button>
          </div>
        ) : (
          companyLink(<><CompanyLogo company={co} /><span>{co.name}</span>{co.openRoles > 1 && <span className="c">· {co.openRoles.toLocaleString("en-US")} open jobs</span>}</>, "jd-co")
        )}
        <div className="jd-title">
          {inSheet ? <h2 className="dt">{job.title}</h2> : <h1 className="dt">{job.title}</h1>}
          {m && inSheet && <MatchBadge score={m.score} size="lg" />}
        </div>
        <ul className="jd-tags" aria-label="Job facts">
          <li className={`tg ${job.pay ? "money" : "mute"}`}>{payRange(job.pay)}</li>
          <li className="tg">{where}</li>
          {job.setting !== "Remote" && <li className="tg">{job.setting}</li>}
          <li className="tg">{job.level}{job.yoe ? ` · ${job.yoe}` : ""}</li>
          {job.employmentType && <li className="tg">{typeLabel(job.employmentType)}</li>}
          <li className={`tg ${job.visa === "yes" ? "yes" : job.visa === "no" ? "no" : "mute"}`}>
            {job.visa === "yes" ? "✓ Sponsors visas" : job.visa === "no" ? "No visa sponsorship" : "Visa: not stated"}
          </li>
          {job.clearance && <li className="tg no">Clearance required</li>}
        </ul>
        <div className="jd-trust">
          {FEATURES.trustLine ? (
            <TrustLine job={job} ats={site} />
          ) : job.closed ? (
            <><span className="dot bad" /><b className="closed">Closed</b> · taken down from {site} {checkedAgo(job.checkedMinutesAgo)}</>
          ) : (
            <><span className="dot" /><b>Still open</b> · checked {checkedAgo(job.checkedMinutesAgo)} on {site} · posted {ago(job.postedHoursAgo)}</>
          )}
        </div>
      </div>
      {!inSheet && (
        <div className="jd-acts">
          <div className="jd-btns">
            {apply("btn")}
            {save("btn")}
          </div>
          {m && (
            <a href="#match" className="jd-score" title="See how it's scored">
              <MatchBadge score={m.score} size="lg" />
              <span><b>{matchWord(m.score)}</b><span className="c">for you</span></span>
            </a>
          )}
        </div>
      )}
    </header>
  );

  const wants = job.wants ?? [];
  const article = (
    <article className="jd-art">
      {FEATURES.aiFacts && job.aiSummary?.length ? (
        <section className="jd-short">
          <h2>At a glance <span className="c">✨ AI summary</span></h2>
          <ul>
            {job.aiSummary.map((x, i) => {
              // Lines read "what you'd do", "Stack: ...", "Team: ..."; show the label in bold.
              const m = /^(Stack|Team)\s*:\s*(.*)$/i.exec(x);
              const label = m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : i === 0 ? "Work" : "";
              return <li key={x}>{label && <b>{label}: </b>}{m ? m[2] : x}</li>;
            })}
          </ul>
        </section>
      ) : null}
      {job.summary.length > 0 && (
        <section>
          <h2>What you&apos;d do</h2>
          <ul>{job.summary.map((x) => <li key={x}>{x}</li>)}</ul>
        </section>
      )}
      {(wants.length > 0 || job.mustHave.length + job.niceToHave.length > 0) && (
        <section>
          <h2>What they want</h2>
          {wants.length > 0 && <ul>{wants.map((x) => <li key={x}>{x}</li>)}</ul>}
          {job.mustHave.length + job.niceToHave.length > 0 && (
            <div className="jd-skills">
              {job.mustHave.length > 0 && <span className="lbl">Must have</span>}
              {job.mustHave.map((s) => <span key={s} className="s must">{s}</span>)}
              {job.niceToHave.length > 0 && <span className="lbl">Nice to have</span>}
              {job.niceToHave.map((s) => <span key={s} className="s">{s}</span>)}
            </div>
          )}
        </section>
      )}
      {FEATURES.aiMatch && (m && profile ? <section id="match"><MatchBreakdown m={m} jobId={job.id} resumeName={profile.resumeName} tailor={<TailorButton job={job} />} /></section> : profileReady && <section><MatchPrompt signedIn={!!user} /></section>)}
      {page?.description ?? (
        <section>
          <h2>Full job description</h2>
          <p className="c jd-note">Read the whole posting on the job page{job.postingUrl ? <>, or on <a className="lnk" href={job.postingUrl} target="_blank" rel="noopener noreferrer">{site} ↗</a></> : null}.</p>
          {id > 0 && <Link href={jobPath(job)} className="btn sm">Open job page</Link>}
        </section>
      )}
    </article>
  );

  if (inSheet) {
    return (
      <div className="jd jd-sheet">
        {head}
        {article}
        <div className="jd-links">
          {co.openRoles > 1 && companyLink(<>Only {co.name} jobs</>, "btn sm")}
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              hideCompany(co.id);
              onClose();
              showToast(`Hidden ${co.name}. Undo in Alerts.`);
            }}
          >
            Hide {co.name}
          </button>
          <button type="button" className="btn sm" onClick={report}>Report closed or fake</button>
        </div>
        <div className="jd-foot">
          {apply("btn")}
          {save("btn")}
          {id > 0 && <Link href={jobPath(job)} className="btn open-page">Open page</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="jd jd-page">
      {head}
      <div className="jd-grid">
        <div className="jd-main">
          {article}
          {page?.below}
        </div>
        <aside className="jd-aside">
          <div className="jd-apply">
            <div className="c">{job.pay ? "Posted pay, yearly base" : "Pay"}</div>
            <div className="big">{job.pay ? payRange(job.pay).replace("–", " – ") : "Not listed"}</div>
            {apply("btn wide")}
            <TailorButton job={job} label="✦ Tailor my resume first" className="btn sm tailor-cta wide" />
            <div className="row2">
              {save("btn sm")}
              <button type="button" className="btn sm" onClick={share}>↗ Share</button>
            </div>
            {!job.closed && <p className="fine">You apply on {site}. No sign-up needed here.</p>}
          </div>
          {page?.aside}
          <p className="jd-report">Job looks closed or fake? <button type="button" className="lnk" onClick={report}>Report it</button></p>
        </aside>
      </div>
      <div className="jd-bar">
        {apply("btn")}
        <TailorButton job={job} label="✦ Tailor" className="btn tailor-cta tl-bar-btn" />
        {save("btn heart", true)}
      </div>
    </div>
  );
}
