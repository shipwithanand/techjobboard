"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { companyName, useJobCount } from "@/lib/jobs-client";
import { useGuestAlerts } from "@/lib/guest-alerts";
import { useStore } from "@/lib/store";
import type { AlertFrequency, Filters } from "@/lib/types";

const FREQS: AlertFrequency[] = ["Instant", "Daily digest", "Weekly", "Off"];

export function AlertsList() {
  const router = useRouter();
  const { alerts, hidden, hydrated, authReady, user, setAlertFrequency, deleteAlert, unhideCompany, setFilters, setQuery, showToast } = useStore();
  const [testing, setTesting] = useState(false);
  const guest = useGuestAlerts(hydrated);
  // Signed in with the same email, those alerts are already in the account list above.
  const guestShown = guest.list.filter((a) => !user || a.email !== user.email.toLowerCase());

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
      <p className="sub">{user ? "Alerts are saved to your account." : "No account needed: each alert emails the address you gave."} We email you when new jobs match: instant alerts within about 2 hours of a job going live, daily digests around 7:30 AM Eastern, weekly ones on Monday mornings. Every alert you have goes into one email.</p>

      {hydrated && authReady && !user && guest.loaded && guest.list.length === 0 && (
        <div className="locked">
          <div className="modal-ic" aria-hidden="true">🔔</div>
          <div>
            <b style={{ fontSize: "1.125rem" }}>No alerts in this browser yet</b>
            <p className="c">
              Search for jobs, then tap &quot;Save as alert&quot;. All we need is your email, no account or password.
              We&apos;ll tell you when new jobs match: instantly, once a day, or once a week.
            </p>
            <div className="modal-acts left">
              <Link href="/search" className="btn p">Search jobs</Link>
              <Link href="/login?mode=login&next=%2Falerts" className="lnk">Have an account? Log in</Link>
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

      {guestShown.length > 0 && (
        <>
          {user && <h2 style={{ fontSize: "1.25rem" }}>Also made in this browser</h2>}
          {!user && <p className="c" style={{ margin: "0 0 0.875rem" }}>Alerts made in this browser. Each one emails the address shown.</p>}
          {guestShown.map((a) => (
            <div className={`al ${a.status === "on" ? "" : "off"}`} key={a.id}>
              <div>
                <b style={{ fontSize: "1rem" }}>{a.name}</b>
                <span className={`st ${a.status}`}>{a.status === "pending" ? "Check your email" : a.status === "off" ? "Paused" : "On"}</span>
                <div className="c">
                  ✉️ <span className="mail">{a.email}</span>
                  {a.status === "pending" ? " · Tap the link we sent to turn it on" : ""}
                </div>
                <AlertCount filters={a.filters} hidden={hidden} />
              </div>
              <div className="al-actions">
                <select
                  value={a.frequency}
                  aria-label="How often"
                  onChange={(e) => guest.update(a, e.target.value as AlertFrequency).catch((x) => showToast(x.message, 3500))}
                >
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
                <button className="btn sm" onClick={() => guest.remove(a).catch((x) => showToast(x.message, 3500))}>Delete</button>
              </div>
            </div>
          ))}
        </>
      )}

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
