"use client";

import { ago, checkedAgo, payRange } from "@/lib/filters";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { FEATURES } from "@/lib/features";
import { MatchBadge } from "./MatchBadge";
import { TrustLine } from "./TrustLine";

export function JobCard({ job, onOpen }: { job: Job; onOpen: (id: number) => void }) {
  const { saved, toggleSave, matchFor } = useStore();
  const m = matchFor(job);
  const have = new Set(m ? [...m.matchedSkills, ...m.matchedNice] : []);
  // With AI job facts on, a card shows the top 5 skills (the AI lists the most important first);
  // the job page shows them all.
  const cap = FEATURES.aiFacts ? 5 : Infinity;
  const must = job.mustHave.slice(0, cap);
  const nice = job.niceToHave.slice(0, Math.max(0, cap - must.length));
  const more = job.mustHave.length + job.niceToHave.length - must.length - nice.length;
  const co = job.company;
  const st = saved[job.id];
  return (
    <article className="card">
      <button className={`heart ${st ? "on" : ""}`} onClick={() => toggleSave(job.id)} aria-label={`${st ? "Unsave" : "Save"} ${job.title}`} aria-pressed={!!st}>
        {st ? "♥" : "♡"}
      </button>
      <button className="card-body" onClick={() => onOpen(job.id)}>
        <div className="card-top">
          <CompanyLogo company={co} />
          {m && <MatchBadge score={m.score} />}
        </div>
        <div className="t">
          {job.title}
          {job.postedHoursAgo <= 12 && <span className="new">NEW</span>}
        </div>
        <div className="c">
          {co.name} · {job.location}
          {FEATURES.trustLine && <> · {job.level}</>}
        </div>
        <div className={`pay ${job.pay ? "" : "none"}`}>{payRange(job.pay)}</div>
        <div className="sk">
          {must.map((s) => (
            <span key={s} className={`req ${m ? (have.has(s) ? "got" : "gap") : ""}`}>{s}</span>
          ))}
          {nice.map((s) => (
            <span key={s} className={have.has(s) ? "got" : ""}>{s}</span>
          ))}
          {more > 0 && (
            <span className="more" tabIndex={0} aria-label={`All skills: ${[...job.mustHave, ...job.niceToHave].join(", ")}`}>
              +{more}
              <span className="sk-pop" role="tooltip">
                <b>Must have</b>
                <span className="sk-pop-list">{job.mustHave.map((s) => <i key={s} className="req">{s}</i>)}</span>
                {job.niceToHave.length > 0 && (
                  <>
                    <b>Nice to have</b>
                    <span className="sk-pop-list">{job.niceToHave.map((s) => <i key={s}>{s}</i>)}</span>
                  </>
                )}
              </span>
            </span>
          )}
        </div>
        <div className="f">
          {FEATURES.trustLine ? (
            <TrustLine job={job} />
          ) : (
            <>
              <span className="dot" />
              Verified {checkedAgo(job.checkedMinutesAgo)} · {job.level} · posted {ago(job.postedHoursAgo)}
            </>
          )}
          {st && <span className="stt">{st.stage}</span>}
        </div>
      </button>
    </article>
  );
}
