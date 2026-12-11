"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { companyName, useJobCount } from "@/lib/jobs-client";
import { useStore } from "@/lib/store";
import type { AlertFrequency, Filters } from "@/lib/types";

const FREQS: AlertFrequency[] = ["Instant", "Daily digest", "Weekly", "Off"];

export function AlertsList() {
  const router = useRouter();
  const { alerts, hidden, hydrated, authReady, user, setAlertFrequency, deleteAlert, unhideCompany, setFilters, setQuery, showToast } = useStore();
  const [testing, setTesting] = useState(false);

  async function sendTest() {
    setTesting(true);
    try {
      const r = await fetch("/api/alerts/test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await r.json().catch(() => ({}));
      showToast(r.ok ? `Test email sent to ${body.email ?? "your inbox"}` : body.error ?? "The test email didn't send.", 3500);
    } catch {
      showToast("The test email didn't send. Check your connection.", 3500);
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="view">
      <h2>Alerts</h2>
      <p className="sub">Alerts are saved to your account. We email you when new jobs match: instant alerts within about 2 hours of a job going live, daily digests around 7:30 AM Eastern, weekly ones on Monday mornings. Every alert you have goes into one email.</p>

      {hydrated && authReady && !user && (
        <div className="locked">
          <div className="modal-ic" aria-hidden="true">🔔</div>
          <div>
            <b style={{ fontSize: "1.125rem" }}>Log in to get job alerts</b>
            <p className="c">
              Save any search as an alert and we&apos;ll tell you when new jobs match it: instantly, once a day, or once a week.
              Alerts need a free account so we know where to send them.
            </p>
            <div className="modal-acts left">
              <Link href="/login?mode=signup&next=%2Falerts" className="btn p">Sign up free</Link>
              <Link href="/login?mode=login&next=%2Falerts" className="btn">Log in</Link>
              <Link href="/search" className="lnk">Keep browsing →</Link>
            </div>
          </div>
        </div>
      )}
      {hydrated && user && alerts.length === 0 && <p className="c">No alerts yet. Search, then tap &quot;Save as alert&quot;.</p>}
      {user && alerts.length > 0 && (
        <div className="al-test">
          <button className="btn sm" disabled={testing} onClick={sendTest}>
            {testing ? "Sending…" : "Send test email"}
          </button>
          <span className="c">Emails you now what your alert email looks like, with the newest jobs for each alert.</span>
        </div>
      )}
      {user && alerts.map((a) => (
        <div className="al" key={a.id}>
          <div>
            <b style={{ fontSize: "1rem" }}>{a.name}</b>
            <AlertCount filters={a.filters} hidden={hidden} />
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
              {companyName(k)}
              <button onClick={() => unhideCompany(k)} aria-label={`Show ${companyName(k)} again`}>×</button>
            </span>
          ))}
        </div>
      ) : (
        <p className="c">None. Use &quot;Hide company&quot; on any job.</p>
      )}
    </section>
  );
}

function AlertCount({ filters, hidden }: { filters: Filters; hidden: string[] }) {
  const n = useJobCount(filters, hidden);
  return <div className="c">{n == null ? "Counting live jobs…" : `${n.toLocaleString()} live job${n === 1 ? "" : "s"} match right now`}</div>;
}
