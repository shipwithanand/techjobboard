"use client";

// "Jobs near you": the home page box, the state picker, and the search page's "Near me" chip.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ago, emptyFilters, payRange } from "@/lib/filters";
import { jobPath } from "@/lib/job-url";
import { fetchNear, useHomeState } from "@/lib/near-client";
import { searchHref } from "@/lib/search-url";
import type { NearResult } from "@/lib/server/near";
import type { Filters } from "@/lib/types";
import { US_STATES, stateName } from "@/lib/us-states";
import { CompanyLogo } from "./CompanyLogo";
import { Modal } from "./Modal";

interface PickerProps {
  open: boolean;
  onClose: () => void;
  current: string;
  detected: string;
  onChoose: (state: string) => void;
}

/** "Where do you live?": the detected state first, then every state with its open jobs. */
export function StatePicker({ open, onClose, current, detected, onChoose }: PickerProps) {
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!open) return;
    setQ("");
    // Every state's count comes with any state's data; reuse the one we likely have already.
    fetchNear(current || detected || "CA").then((d) => d && setCounts(d.counts));
  }, [open, current, detected]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return Object.entries(US_STATES).filter(([code, name]) => !t || name.toLowerCase().includes(t) || code.toLowerCase() === t);
  }, [q]);
  const pick = (s: string) => {
    onChoose(s);
    onClose();
  };
  const loaded = Object.keys(counts).length > 0;
  const n = (s: string) => (loaded ? <span className="sp-n">{(counts[s] ?? 0).toLocaleString()}</span> : null);
  return (
    <Modal open={open} onClose={onClose} label="Choose your state">
      <button className="btn sm modal-x" onClick={onClose} aria-label="Close">✕</button>
      <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">📍</div>
      <h2>Where do you live?</h2>
      <p className="c">We&apos;ll show jobs in your state. Saved in this browser only.</p>
      <input className="inp sp-search" placeholder="Search states" aria-label="Search states" value={q} onChange={(e) => setQ(e.target.value)} data-autofocus />
      {detected && !q && (
        <button className={`sp-detected ${current === detected ? "on" : ""}`} onClick={() => pick(detected)}>
          <span>📍 <b>{stateName(detected)}</b></span>
          {n(detected)}
        </button>
      )}
      <div className="sp-list">
        {list.map(([code, name]) => (
          <button key={code} className={`sp-item ${current === code ? "on" : ""}`} aria-pressed={current === code} onClick={() => pick(code)}>
            <span>{name}</span>
            {n(code)}
          </button>
        ))}
        {!list.length && <p className="c">No state matches “{q}”.</p>}
      </div>
      <div className="modal-acts left">
        <button className="lnk" onClick={() => pick("")}>Don&apos;t show jobs near me</button>
      </div>
    </Modal>
  );
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Home page box: newest jobs in the visitor's state. Hidden when we don't know the state or they turned it off. */
export function NearYouRow() {
  const home = useHomeState();
  const [data, setData] = useState<NearResult | null>(null);
  const [picker, setPicker] = useState(false);
  useEffect(() => {
    setData(null);
    if (home.state) fetchNear(home.state).then(setData);
  }, [home.state]);

  const pickerEl = <StatePicker open={picker} onClose={() => setPicker(false)} current={home.state} detected={home.detected} onChoose={home.choose} />;
  if (!home.state || !data) return pickerEl;
  const name = stateName(home.state);
  return (
    <section className="near" aria-label={`Jobs near you in ${name}`}>
      <div className="near-head">
        <div>
          <h2><span aria-hidden="true">📍 </span>Jobs near you in <mark>{name}</mark></h2>
          <p className="c">
            {data.total
              ? `${data.total.toLocaleString()} open tech job${data.total === 1 ? "" : "s"} in ${name}${data.cities.length ? `, most in ${list(data.cities.map((c) => c.name))}` : ""}.`
              : `No open tech jobs in ${name} right now. We add new ones every couple of hours.`}
          </p>
        </div>
        <button className="lnk" onClick={() => setPicker(true)}>Not in {name}? Change</button>
      </div>
      {data.jobs.length > 0 && (
        <div className="near-grid">
          {data.jobs.map((j) => (
            <Link key={j.id} href={jobPath(j)} className="card mini">
              <CompanyLogo company={j.company} />
              <div className="t">{j.title}</div>
              <div className="c">{j.company.name} · {j.location}</div>
              <div className={`pay ${j.pay ? "" : "none"}`}>{payRange(j.pay)}</div>
              <div className="f"><span className="dot" />Posted {ago(j.postedHoursAgo)}</div>
            </Link>
          ))}
        </div>
      )}
      {data.total > 0 && (
        <div className="near-foot">
          <Link href={searchHref({ ...emptyFilters(), state: home.state })} className="btn p">
            See all {data.total.toLocaleString()} {name} jobs →
          </Link>
        </div>
      )}
      {pickerEl}
    </section>
  );
}

/** Search page: the "Near me" chip, the note under the chips, its tag, and the picker. */
export function useNearChip(F: Filters, update: (patch: Partial<Filters>) => void) {
  const home = useHomeState();
  const [picker, setPicker] = useState(false);
  const on = !!F.state;
  const shown = F.state || home.state;
  const toggle = () => (on ? update({ state: "" }) : home.state ? update({ state: home.state }) : setPicker(true));
  const choose = (s: string) => {
    home.choose(s);
    update({ state: s });
  };
  const name = on ? stateName(F.state) : "";
  return {
    chip: (
      <button className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={toggle}>
        📍 {shown ? `Near me · ${stateName(shown)}` : "Near me"}
      </button>
    ),
    note: on ? (
      <div className="near-note">
        <span>
          Showing jobs in <b>{name}</b>
          {F.setting === "Remote" ? " and remote jobs" : ""}.
        </span>
        <button className="lnk" onClick={() => setPicker(true)}>Change state</button>
        {F.setting !== "Remote" && <span className="c">Tip: add <b>Remote</b> to also see remote jobs you can do from {name}.</span>}
      </div>
    ) : null,
    tag: on ? { label: `In ${name}`, remove: () => update({ state: "" }) } : null,
    picker: <StatePicker open={picker} onClose={() => setPicker(false)} current={F.state || home.state} detected={home.detected} onChoose={choose} />,
  };
}
