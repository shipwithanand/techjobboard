"use client";

import { COMPANIES, JOBS } from "@/lib/data";
import { payRange } from "@/lib/filters";
import { useStore } from "@/lib/store";
import { TRACKER_STAGES, type TrackerStage } from "@/lib/types";

const DAY = 86_400_000;
const GHOST_AFTER_DAYS = 21;

export function TrackerBoard() {
  const { saved, moveJob, hydrated } = useStore();
  const ids = Object.keys(saved).map(Number);
  const now = Date.now();

  return (
    <section className="view">
      <h2>Your job hunt</h2>
      <p className="sub">
        Save jobs, apply on the company&apos;s site, then move them along. Anything with no reply for {GHOST_AFTER_DAYS} days gets a nudge to move it to Ghosted.
      </p>
      <div className="board">
        {TRACKER_STAGES.map((stage) => {
          const inStage = hydrated ? ids.filter((i) => saved[i].stage === stage) : [];
          return (
            <div className="col" key={stage}>
              <h4>
                <span>{stage}</span>
                <span>{inStage.length}</span>
              </h4>
              {inStage.length === 0 && <p className="c" style={{ margin: 4 }}>Nothing here yet.</p>}
              {inStage.map((id) => {
                const job = JOBS.find((j) => j.id === id);
                if (!job) return null;
                const co = COMPANIES[job.companyId];
                const days = Math.floor((now - saved[id].since) / DAY);
                return (
                  <div className="tc" key={id}>
                    <b>{job.title}</b>
                    <span className="c">{co.name} · {payRange(job.pay)}</span>
                    {stage === "Applied" && days >= GHOST_AFTER_DAYS && <div className="warn">No reply for {days} days. Ghosted?</div>}
                    <select value={stage} aria-label={`Move ${job.title}`} onChange={(e) => moveJob(id, e.target.value as TrackerStage | "remove")}>
                      {TRACKER_STAGES.map((s) => <option key={s}>{s}</option>)}
                      <option value="remove">Remove</option>
                    </select>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
