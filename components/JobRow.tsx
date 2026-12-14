"use client";

import { ago, payRange } from "@/lib/filters";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { FEATURES } from "@/lib/features";
import { MatchBadge } from "./MatchBadge";
import { TrustLine } from "./TrustLine";

/** Compact one-line version of a job for the List view. */
export function JobRow({ job, onOpen }: { job: Job; onOpen: (id: number) => void }) {
  const { saved, toggleSave, matchFor } = useStore();
  const co = job.company;
  const st = saved[job.id];
  const m = matchFor(job);
  const have = new Set(m ? [...m.matchedSkills, ...m.matchedNice] : []);
  const allSkills = [...job.mustHave, ...job.niceToHave];
  const skills = allSkills.slice(0, 3);
  // With AI job facts on, "+N" shows how many more; hover it to see them all.
  const more = FEATURES.aiFacts ? allSkills.length - skills.length : 0;

  return (
    <li className="row">
      <button className="row-body" onClick={() => onOpen(job.id)}>
        <CompanyLogo company={co} />
        <span className="row-main">
          <b className="row-title">
            {job.title}
            {job.postedHoursAgo <= 12 && <span className="new">NEW</span>}
            {st && <span className="stt">{st.stage}</span>}
          </b>
          <span className="c">
            {co.name} · {job.location} · {job.level}
          </span>
          {FEATURES.trustLine && <TrustLine job={job} className="row-trust" />}
        </span>
        <span className="row-skills sk">
          {skills.map((s) => (
            <span key={s} className={have.has(s) ? "got" : ""}>{s}</span>
          ))}
          {more > 0 && <span className="more" title={allSkills.join(", ")}>+{more}</span>}
        </span>
        <span className={`pay row-pay ${job.pay ? "" : "none"}`}>{job.pay ? payRange(job.pay) : "—"}</span>
        <span className="c row-age">{ago(job.postedHoursAgo)}</span>
        {m ? <MatchBadge score={m.score} /> : <span className="row-nomatch" aria-hidden="true" />}
      </button>
      <button className={`heart row-heart ${st ? "on" : ""}`} onClick={() => toggleSave(job.id)} aria-label={`${st ? "Unsave" : "Save"} ${job.title}`} aria-pressed={!!st}>
        {st ? "♥" : "♡"}
      </button>
    </li>
  );
}
