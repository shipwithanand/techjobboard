"use client";

import { COMPANIES } from "@/lib/data";
import { ago, checkedAgo, payRange } from "@/lib/filters";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { MatchBadge } from "./MatchBadge";

export function JobCard({ job, onOpen }: { job: Job; onOpen: (id: number) => void }) {
  const { saved, toggleSave, matchById } = useStore();
  const m = matchById[job.id];
  const have = new Set(m ? [...m.matchedSkills, ...m.matchedNice] : []);
  const co = COMPANIES[job.companyId];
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
        </div>
        <div className="pay">{payRange(job.pay)}</div>
        <div className="sk">
          {job.mustHave.map((s) => (
            <span key={s} className={`req ${m ? (have.has(s) ? "got" : "gap") : ""}`}>{s}</span>
          ))}
          {job.niceToHave.map((s) => (
            <span key={s} className={have.has(s) ? "got" : ""}>{s}</span>
          ))}
        </div>
        <div className="f">
          <span className="dot" />
          Checked {checkedAgo(job.checkedMinutesAgo)} · {job.level} · posted {ago(job.postedHoursAgo)}
          {st && <span className="stt">{st.stage}</span>}
        </div>
      </button>
    </article>
  );
}
