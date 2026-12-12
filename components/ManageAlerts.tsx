"use client";

import Link from "next/link";
import { useState } from "react";
import { searchHref } from "@/lib/search-url";
import type { AlertFrequency, Filters } from "@/lib/types";

const FREQS: AlertFrequency[] = ["Instant", "Daily digest", "Weekly", "Off"];
type A = { id: string; name: string; filters: Filters; frequency: AlertFrequency };

/** Alert list for the signed link in alert emails. */
export function ManageAlerts({ u, t, email, initial, unsubscribeAll }: { u: string; t: string; email: string; initial: A[]; unsubscribeAll: string }) {
  const [alerts, setAlerts] = useState(initial);
  const [err, setErr] = useState("");
  async function send(body: Record<string, unknown>) {
    setErr("");
    const r = await fetch("/api/email/manage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ u, t, ...body }) }).catch(() => null);
    if (!r?.ok) setErr("That didn't save. Try again.");
    return !!r?.ok;
  }
  return (
    <section className="view">
      <h2>Your job alerts</h2>
      <p className="sub">For <b style={{ color: "var(--ink)" }}>{email}</b>. Changes save right away.</p>
      {err && <p className="c" style={{ color: "var(--bad)" }}>{err}</p>}
      {alerts.length === 0 && <p className="c">No alerts left. <Link className="lnk" href="/search">Search and save a new one →</Link></p>}
      {alerts.map((a) => (
        <div className={`al ${a.frequency === "Off" ? "off" : ""}`} key={a.id}>
          <div>
            <b style={{ fontSize: "1rem" }}>{a.name}</b>
            <div className="c">{a.frequency === "Off" ? "Paused. No emails for this one." : a.frequency}</div>
          </div>
          <div className="al-actions">
            <select
              value={a.frequency}
              aria-label="How often"
              onChange={async (e) => {
                const f = e.target.value as AlertFrequency;
                if (await send({ id: a.id, frequency: f })) setAlerts((l) => l.map((x) => (x.id === a.id ? { ...x, frequency: f } : x)));
              }}
            >
              {FREQS.map((f) => <option key={f}>{f}</option>)}
            </select>
            <Link href={searchHref(a.filters)} className="btn sm">See jobs</Link>
            <button className="btn sm" onClick={async () => (await send({ id: a.id, delete: true })) && setAlerts((l) => l.filter((x) => x.id !== a.id))}>Delete</button>
          </div>
        </div>
      ))}
      <div className="mg-foot">
        <span className="c">Lost this page? Every alert email has a &quot;Manage alerts&quot; link.</span>
        <a className="lnk" href={unsubscribeAll}>Unsubscribe from all alerts</a>
      </div>
    </section>
  );
}
