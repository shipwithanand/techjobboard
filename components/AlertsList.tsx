"use client";

import { useRouter } from "next/navigation";
import { COMPANIES, JOBS } from "@/lib/data";
import { matches } from "@/lib/filters";
import { useStore } from "@/lib/store";
import type { AlertFrequency } from "@/lib/types";

const FREQS: AlertFrequency[] = ["Instant", "Daily digest", "Weekly", "Off"];

export function AlertsList() {
  const router = useRouter();
  const { alerts, hidden, profile, hydrated, setAlertFrequency, deleteAlert, unhideCompany, setFilters, setQuery } = useStore();

  return (
    <section className="view">
      <h2>Alerts</h2>
      <p className="sub">Instant alerts arrive within about an hour of a job going live. Daily digests land at 7:30 AM.</p>

      {hydrated && alerts.length === 0 && <p className="c">No alerts yet. Search, then tap &quot;Save as alert&quot;.</p>}
      {alerts.map((a) => (
        <div className="al" key={a.id}>
          <div>
            <b style={{ fontSize: "1rem" }}>{a.name}</b>
            <div className="c">{JOBS.filter((j) => matches(j, a.filters, hidden, profile)).length} live jobs match right now</div>
          </div>
          <div className="al-actions">
            <select value={a.frequency} aria-label="How often" onChange={(e) => setAlertFrequency(a.id, e.target.value as AlertFrequency)}>
              {FREQS.map((f) => <option key={f}>{f}</option>)}
            </select>
            <button
              className="btn sm"
              onClick={() => {
                setFilters(structuredClone(a.filters));
                setQuery("");
                router.push("/search");
              }}
            >
              See jobs
            </button>
            <button className="btn sm" onClick={() => deleteAlert(a.id)}>Delete</button>
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: "1.25rem" }}>Hidden companies</h2>
      {hidden.length ? (
        <div>
          {hidden.map((k) => (
            <span className="tag" style={{ margin: "0 8px 8px 0" }} key={k}>
              {COMPANIES[k]?.name ?? k}
              <button onClick={() => unhideCompany(k)} aria-label={`Show ${COMPANIES[k]?.name ?? k} again`}>×</button>
            </span>
          ))}
        </div>
      ) : (
        <p className="c">None. Use &quot;Hide company&quot; on any job.</p>
      )}
    </section>
  );
}
