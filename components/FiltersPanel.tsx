"use client";

import { useState } from "react";
import { FAMILIES, STACK, STAGES } from "@/lib/constants";
import { useJobCount } from "@/lib/jobs-client";
import { useStore } from "@/lib/store";
import type { Stage } from "@/lib/types";

const POSTED = [
  [0, "Any time"],
  [24, "24 hours"],
  [72, "3 days"],
  [168, "7 days"],
  [720, "30 days"],
] as const;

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

        <div className="grp">
          <h3>Company stage</h3>
          <div className="opts">
            {STAGES.map((v) => (
              <button key={v} className={`opt ${F.stages.includes(v) ? "on" : ""}`} aria-pressed={F.stages.includes(v)} onClick={() => setFilters({ ...F, stages: toggle<Stage>(F.stages, v) })}>
                {v}
              </button>
            ))}
          </div>
        </div>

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
          <h3>Coming soon</h3>
          <div className="opts">
            <span className="opt soon">Sponsors visas</span>
            <span className="opt soon">Open to India</span>
          </div>
        </div>

        <button className="btn p" onClick={onClose}>{count == null ? "Show jobs" : `Show ${count.toLocaleString()} job${count === 1 ? "" : "s"}`}</button>
      </div>
    </>
  );
}
