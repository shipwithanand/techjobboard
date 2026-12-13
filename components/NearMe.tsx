"use client";

// DESIGN MOCKUP ONLY (not for merge). Fakes the visitor's state so the look can be reviewed.
// Real build: an /api/near route reads Vercel's x-vercel-ip-country-region header and returns
// the state plus its newest jobs; the chosen state is kept in localStorage.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ago, payRange } from "@/lib/filters";
import { SAMPLE } from "@/lib/sample-data";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { Modal } from "./Modal";

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington, DC",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
  NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
// Made-up counts for the mockup.
const COUNTS: Record<string, number> = { CA: 2140, NY: 1180, WA: 690, TX: 142, MA: 410, IL: 230, CO: 160, GA: 120, NC: 95, VA: 180, FL: 88, PA: 101, NJ: 77, UT: 64, OR: 58, AZ: 52, MN: 41, OH: 39, MI: 35, DC: 70, MD: 44 };
export const countFor = (s: string) => COUNTS[s] ?? 3 + ((s.charCodeAt(0) * 7 + s.charCodeAt(1)) % 25);

const params = () => (typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search));

/** The visitor's state: one they picked, else the one from their connection. "" = off or unknown. */
export function useVisitorState() {
  const [state, setState] = useState("");
  const [detected, setDetected] = useState("");
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    const p = params();
    const ip = p.get("mockState") ?? "TX";
    setDetected(ip);
    const saved = localStorage.getItem("tjb-state");
    setState(saved === null ? ip : saved);
    setPicked(saved !== null);
  }, []);
  const choose = (s: string) => {
    localStorage.setItem("tjb-state", s);
    setState(s);
    setPicked(true);
  };
  return { state, detected, picked, choose };
}

const extra = (id: number, base: number, title: string, location: string, postedHoursAgo: number): Job => ({ ...SAMPLE[base], id, title, location, postedHoursAgo });
const TX_JOBS: Job[] = [
  SAMPLE[2],
  extra(901, 3, "Senior Backend Engineer, Risk", "Dallas, TX", 4),
  extra(902, 5, "Platform Engineer", "Houston, TX", 9),
  SAMPLE[11],
];

export function StatePicker({ open, onClose, current, detected, onChoose }: { open: boolean; onClose: () => void; current: string; detected: string; onChoose: (s: string) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(
    () => Object.entries(STATE_NAMES).filter(([code, name]) => !q || name.toLowerCase().includes(q.toLowerCase()) || code.toLowerCase() === q.toLowerCase()),
    [q],
  );
  const pick = (s: string) => {
    onChoose(s);
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} label="Choose your state">
      <button className="btn sm modal-x" onClick={onClose} aria-label="Close">✕</button>
      <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">📍</div>
      <h2>Where do you live?</h2>
      <p className="c">We&apos;ll show jobs in your state first. Saved in this browser only.</p>
      <input className="inp sp-search" placeholder="Search states" value={q} onChange={(e) => setQ(e.target.value)} data-autofocus />
      {detected && !q && (
        <button className={`sp-detected ${current === detected ? "on" : ""}`} onClick={() => pick(detected)}>
          <span>📍 <b>{STATE_NAMES[detected]}</b> <span className="c">from your connection</span></span>
          <span className="sp-n">{countFor(detected).toLocaleString()}</span>
        </button>
      )}
      <div className="sp-list" role="list">
        {list.map(([code, name]) => (
          <button key={code} role="listitem" className={`sp-item ${current === code ? "on" : ""}`} onClick={() => pick(code)}>
            <span>{name}</span>
            <span className="sp-n">{countFor(code).toLocaleString()}</span>
          </button>
        ))}
      </div>
      <div className="modal-acts left">
        <button className="lnk" onClick={() => pick("")}>Don&apos;t show jobs near me</button>
      </div>
    </Modal>
  );
}

/** Home page row: newest jobs in the visitor's state. Hidden when the state is unknown or turned off. */
export function NearYouRow() {
  const { state, detected, picked, choose } = useVisitorState();
  const [picker, setPicker] = useState(false);
  useEffect(() => setPicker(params().get("picker") === "1"), []);
  if (!state) return <StatePicker open={picker} onClose={() => setPicker(false)} current={state} detected={detected} onChoose={choose} />;
  const name = STATE_NAMES[state];
  const n = countFor(state);
  return (
    <section className="near" aria-label={`Jobs near you in ${name}`}>
      <div className="near-head">
        <div>
          <h2><span aria-hidden="true">📍 </span>Jobs near you in <mark>{name}</mark></h2>
          <div className="near-cities">
            <span className="c">{n.toLocaleString()} open in {name}:</span>
            <Link href="/search" className="chip sm">Austin · 96</Link>
            <Link href="/search" className="chip sm">Dallas · 28</Link>
            <Link href="/search" className="chip sm">Houston · 18</Link>
          </div>
        </div>
        <button className="lnk" onClick={() => setPicker(true)}>Not in {name}? Change</button>
      </div>
      <div className="near-grid">
        {TX_JOBS.map((j) => (
          <Link key={j.id} href="/search" className="card mini">
            <CompanyLogo company={j.company} />
            <div className="t">{j.title}</div>
            <div className="c">{j.company.name} · {j.location}</div>
            <div className={`pay ${j.pay ? "" : "none"}`}>{payRange(j.pay)}</div>
            <div className="f"><span className="dot" />Posted {ago(j.postedHoursAgo)}</div>
          </Link>
        ))}
      </div>
      <div className="near-foot">
        <Link href="/search?near=1" className="btn p">See all {n.toLocaleString()} {name} jobs →</Link>
        <span className="c">{picked ? "You picked this state." : "Guessed from your internet connection. We never ask for your exact location."}</span>
      </div>
      <StatePicker open={picker} onClose={() => setPicker(false)} current={state} detected={detected} onChoose={choose} />
    </section>
  );
}

/** Search page: the "Near me" chip, its note, and the picker. */
export function useNearChip() {
  const v = useVisitorState();
  const [on, setOn] = useState(false);
  const [picker, setPicker] = useState(false);
  useEffect(() => {
    setOn(params().get("near") === "1");
    setPicker(params().get("picker") === "1");
  }, []);
  const name = v.state ? STATE_NAMES[v.state] : "";
  const chip = (
    <button className={`chip near-chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => (v.state ? setOn(!on) : setPicker(true))}>
      📍 {name ? `Near me · ${name}` : "Near me"}
    </button>
  );
  const note = on && name ? (
    <div className="near-note">
      <span>Showing jobs in <b>{name}</b>{v.picked ? "" : ", guessed from your connection"}.</span>
      <button className="lnk" onClick={() => setPicker(true)}>Change state</button>
      <span className="c">Tip: add <b>Remote</b> to also see remote jobs you can do from {name}.</span>
    </div>
  ) : null;
  const picker_ = <StatePicker open={picker} onClose={() => setPicker(false)} current={v.state} detected={v.detected} onChoose={(s) => { v.choose(s); setOn(!!s); }} />;
  const filter = (jobs: Job[]) => (on && v.state === "TX" ? [...TX_JOBS, ...jobs.filter((j) => /Austin|TX/.test(j.location) && !TX_JOBS.some((t) => t.id === j.id))] : jobs);
  const tag = on && name ? { label: `In ${name}`, remove: () => setOn(false) } : null;
  return { chip, note, picker: picker_, filter, tag, on, count: on ? countFor(v.state) : 0 };
}
