"use client";

import { COMPANIES, JOBS } from "@/lib/data";
import { ago, checkedAgo, payRange } from "@/lib/filters";
import { FEATURES } from "@/lib/features";
import { useStore } from "@/lib/store";
import { MatchBadge } from "./MatchBadge";
import { MatchBreakdown, MatchPrompt } from "./MatchBreakdown";

export function JobDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { saved, toggleSave, markApplied, hideCompany, showToast, matchById, profile, user } = useStore();
  const job = JOBS.find((j) => j.id === id);
  if (!job) return null;
  const co = COMPANIES[job.companyId];
  const st = saved[id];
  const m = matchById[id];

  return (
    <>
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      <div className="sh">
        <div className="lg big" style={{ background: co.color }} aria-hidden="true">{co.name[0]}</div>
        <div>
          <b>{co.name}</b>
          <div className="c">{co.stage} · {co.size} people · {co.industry}</div>
        </div>
      </div>
      <div className="dt-row">
        <h2 className="dt">{job.title}</h2>
        {m && <MatchBadge score={m.score} size="lg" />}
      </div>
      <div className="f">
        <span className="dot" />
        Checked live on {co.ats} {checkedAgo(job.checkedMinutesAgo)} · posted {ago(job.postedHoursAgo)}
      </div>

      <div className="acts">
        <a
          href={job.applyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn p"
          onClick={(e) => {
            if (job.applyUrl === "#") e.preventDefault();
            markApplied(id);
          }}
        >
          Apply on {co.name}&apos;s site ↗
        </a>
        <button className={`btn ${st ? "on" : ""}`} onClick={() => toggleSave(id)} aria-pressed={!!st}>
          {st ? `♥ ${st.stage}` : "♡ Save"}
        </button>
      </div>

      <div className="facts">
        <div><small>Pay</small><b>{payRange(job.pay)}</b></div>
        <div><small>Level</small><b>{job.level} · {job.yoe}</b></div>
        <div><small>Where</small><b>{job.location}{job.setting === "Remote" ? "" : ` · ${job.setting}`}</b></div>
        <div><small>On-call</small><b>{job.onCall ? "Yes" : "No"}</b></div>
      </div>

      <section className="box">
        <h3>Skills</h3>
        <div className="sk">
          {job.mustHave.map((s) => <span key={s} className="req">{s} · must</span>)}
          {job.niceToHave.map((s) => <span key={s}>{s} · nice</span>)}
        </div>
      </section>

      {FEATURES.resumeMatch && (m && profile ? <MatchBreakdown m={m} fileName={profile.fileName} /> : <MatchPrompt signedIn={!!user} />)}

      <section className="box">
        <h3>What you&apos;d do</h3>
        <ul>{job.summary.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="hint" style={{ margin: "8px 0 0" }}>Our summary. The full posting is on the company&apos;s site.</p>
      </section>

      <section className="box">
        <h3>About {co.name}</h3>
        <div className="c">{co.stage} · {co.size} people · {co.office} · {co.openRoles} open tech roles</div>
      </section>

      <div className="acts">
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
        <button className="btn sm" onClick={() => showToast("Thanks. We'll re-check this job within the hour.")}>
          Report closed or fake
        </button>
      </div>
    </>
  );
}
