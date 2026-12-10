"use client";

import { useState } from "react";
import { FAMILIES, STACK } from "@/lib/constants";
import { useJobCount } from "@/lib/jobs-client";
import { useStore } from "@/lib/store";
import { EMPLOYMENT_TYPES, YOE_BUCKETS } from "@/lib/filters";
import type { EmploymentType, VisaFilter, YoeBucket } from "@/lib/types";

const POSTED = [
  [0, "Any time"],
  [24, "24 hours"],
  [72, "3 days"],
  [168, "7 days"],
  [720, "30 days"],
] as const;

const VISA: [VisaFilter, string][] = [
  ["", "Any"],
  ["open", "Hide “no sponsorship”"],
  ["yes", "Says it sponsors"],
];

const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

export function FiltersPanel({ onClose }: { onClose: () => void }) {
  const { filters: F, setFilters, hidden } = useStore();
  const [skill, setSkill] = useState("");
  const count = useJobCount(F, hidden);

  const addSkill = (raw: string) => {
    const v = STACK.find((s) => s.toLowerCase() === raw.trim().toLowerCase());
    if (v && !F.include.includes(v)) setFilters({ ...F, include: [...F.include, v], exclude: F.exclude.filter((x) => x !== v) });
    setSkill("");
  };

  // Tap once: include -> exclude. Tap again: remove.
  const cycleSkill = (v: string) => {
    if (F.include.includes(v)) setFilters({ ...F, include: F.include.filter((x) => x !== v), exclude: [...F.exclude, v] });
    else setFilters({ ...F, exclude: F.exclude.filter((x) => x !== v) });
  };

  return (
    <>
      <div className="sheet-head">
        <h2 style={{ margin: 0 }}>More filters</h2>
        <button className="x" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="drawer">
        <div className="grp">
          <h3>Role</h3>
          <div className="opts">
            {FAMILIES.map((v) => (
              <button key={v} className={`opt ${F.families.includes(v) ? "on" : ""}`} aria-pressed={F.families.includes(v)} onClick={() => setFilters({ ...F, families: toggle(F.families, v) })}>
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grp">
          <h3>Years of experience</h3>
          <div className="opts">
            {YOE_BUCKETS.map((b) => (
              <button
                key={b.id}
                className={`opt ${F.yoe.includes(b.id) ? "on" : ""}`}
                aria-pressed={F.yoe.includes(b.id)}
                onClick={() => {
                  const yoe = toggle<YoeBucket>(F.yoe, b.id);
                  setFilters({ ...F, yoe, yoeStated: yoe.length ? F.yoeStated : false });
                }}
              >
                {b.label}
              </button>
            ))}
          </div>
          {F.yoe.length > 0 && (
            <div className="opts">
              <button className={`opt ${F.yoeStated ? "on" : ""}`} aria-pressed={F.yoeStated} onClick={() => setFilters({ ...F, yoeStated: !F.yoeStated })}>
                Only jobs that say how many years
              </button>
            </div>
          )}
          <p className="hint">
            Grouped by the minimum the posting asks for. Jobs that don&apos;t say are kept unless the title rules them out, like a Staff role when you pick 0–1.
          </p>
        </div>

        <div className="grp">
          <h3>Skills</h3>
          <form onSubmit={(e) => { e.preventDefault(); addSkill(skill); }}>
            <input
              className="inp"
              list="stack-list"
              placeholder="Add a skill, e.g. Rust"
              aria-label="Add a skill"
              value={skill}
              onChange={(e) => {
                setSkill(e.target.value);
                if (STACK.some((s) => s.toLowerCase() === e.target.value.toLowerCase())) addSkill(e.target.value);
              }}
            />
          </form>
          <datalist id="stack-list">
            {STACK.map((s) => <option key={s} value={s} />)}
          </datalist>
          <div className="opts">
            {F.include.map((v) => <button key={v} className="opt on" onClick={() => cycleSkill(v)}>{v}</button>)}
            {F.exclude.map((v) => <button key={v} className="opt ex" onClick={() => cycleSkill(v)}>{v}</button>)}
          </div>
          <p className="hint">Tap a skill once to exclude it, twice to remove it.</p>
        </div>

        {/* Company stage is hidden for now: only the starter companies have it, so the filter
            would silently drop most jobs. The stage URL param and saved alerts still work. */}

        <div className="grp">
          <h3>Posted within</h3>
          <div className="opts">
            {POSTED.map(([v, l]) => (
              <button key={v} className={`opt ${F.postedWithinHours === v ? "on" : ""}`} aria-pressed={F.postedWithinHours === v} onClick={() => setFilters({ ...F, postedWithinHours: v })}>
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="grp">
          <h3>Visa sponsorship</h3>
          <div className="opts">
            {VISA.map(([v, l]) => (
              <button key={l} className={`opt ${F.visa === v ? "on" : ""}`} aria-pressed={F.visa === v} onClick={() => setFilters({ ...F, visa: v })}>
                {l}
              </button>
            ))}
          </div>
          <p className="hint">Read from the job posting. Most postings don&apos;t say either way.</p>
        </div>

        <div className="grp">
          <h3>Job type</h3>
          <div className="opts">
            {EMPLOYMENT_TYPES.map(([v, l]) => (
              <button key={v} className={`opt ${F.types.includes(v) ? "on" : ""}`} aria-pressed={F.types.includes(v)} onClick={() => setFilters({ ...F, types: toggle<EmploymentType>(F.types, v) })}>
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="grp">
          <h3>Security clearance</h3>
          <div className="opts">
            <button className={`opt ${F.noClearance ? "on" : ""}`} aria-pressed={F.noClearance} onClick={() => setFilters({ ...F, noClearance: !F.noClearance })}>
              Hide jobs that need a clearance
            </button>
          </div>
        </div>

        <button className="btn p" onClick={onClose}>{count == null ? "Show jobs" : `Show ${count.toLocaleString()} job${count === 1 ? "" : "s"}`}</button>
      </div>
    </>
  );
}
