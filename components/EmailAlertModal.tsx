"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createGuestAlert, lastAlertEmail } from "@/lib/guest-alerts";
import { useStore } from "@/lib/store";
import type { AlertFrequency, Filters } from "@/lib/types";
import { Modal } from "./Modal";

const WHEN: Partial<Record<AlertFrequency, string>> = {
  Instant: "You'll hear within about 2 hours of new ones going live.",
  "Daily digest": "Your first email comes tomorrow morning, around 7:30 AM Eastern.",
  Weekly: "Your first email comes next Monday morning.",
};

const FREQS: { label: string; value: AlertFrequency }[] = [
  { label: "Daily", value: "Daily digest" },
  { label: "Instant", value: "Instant" },
  { label: "Weekly", value: "Weekly" },
];

interface Props {
  /** The search to save, or null when the popup is closed. */
  pending: { name: string; filters: Filters } | null;
  onClose: () => void;
  /** Where "Log in" comes back to. */
  next?: string;
}

/** Signed-out "Save as alert": just an email and how often. The emailed link turns it on. */
export function EmailAlertModal({ pending, onClose, next = "/search" }: Props) {
  const { setPendingAlert } = useStore();
  const [email, setEmail] = useState("");
  const [freq, setFreq] = useState<AlertFrequency>("Daily digest");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ email: string; kind: "new" | "dupe" | "pending"; freq: AlertFrequency } | null>(null);

  useEffect(() => {
    if (!pending) return;
    setEmail(lastAlertEmail());
    setErr("");
    setDone(null);
  }, [pending]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pending || busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await createGuestAlert({ email, name: pending.name, filters: pending.filters, frequency: freq, website: hp });
      setDone({ email: r.alert.email, kind: r.alert.status === "pending" ? "pending" : r.created ? "new" : "dupe", freq: r.alert.frequency });
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const ink = { color: "var(--ink)" };
  return (
    <Modal open={!!pending} onClose={onClose} label="Get these jobs by email">
      <button className="x modal-x" onClick={onClose} aria-label="Close">×</button>
      {done ? (
        done.kind === "new" ? (
          <>
            <div className="modal-ic" aria-hidden="true">🎉</div>
            <h2>You&apos;re all set</h2>
            <p className="c">We&apos;ll email <b style={ink}>{done.email}</b> new jobs for <b style={ink}>{pending?.name}</b>. {WHEN[done.freq] ?? ""}</p>
            <ul className="perks sm">
              <li><span className="ic" style={{ background: "var(--mint)" }} aria-hidden="true">✉️</span>Every email has a one-tap unsubscribe</li>
              <li><span className="ic" style={{ background: "var(--lil)" }} aria-hidden="true">✎</span>Change or delete it any time under Alerts</li>
            </ul>
            <div className="modal-acts">
              <button className="btn p" onClick={onClose} data-autofocus>Keep browsing</button>
              <Link href="/alerts" className="btn" onClick={onClose}>My alerts</Link>
            </div>
          </>
        ) : done.kind === "dupe" ? (
          <>
            <div className="modal-ic" aria-hidden="true">✅</div>
            <h2>You already have this alert</h2>
            <p className="c"><b style={ink}>{done.email}</b> already gets emails for <b style={ink}>{pending?.name}</b>. Find it under Alerts.</p>
            <div className="modal-acts" style={{ marginTop: "1.25rem" }}>
              <button className="btn p" onClick={onClose} data-autofocus>Keep browsing</button>
              <Link href="/alerts" className="btn" onClick={onClose}>My alerts</Link>
            </div>
          </>
        ) : (
          <>
            <div className="modal-ic" aria-hidden="true">📬</div>
            <h2>Check your inbox</h2>
            <p className="c">We sent a link to <b style={ink}>{done.email}</b>. Tap it to confirm, and your alert for <b style={ink}>{pending?.name}</b> is on.</p>
            <ul className="perks sm">
              <li><span className="ic" style={{ background: "var(--sun)" }} aria-hidden="true">⏱</span>The link works for 7 days</li>
              <li><span className="ic" style={{ background: "var(--lil)" }} aria-hidden="true">🔍</span>Not there? Check spam or Promotions</li>
            </ul>
            <div className="modal-acts">
              <button className="btn p" onClick={onClose} data-autofocus>Keep browsing</button>
              <Link href="/alerts" className="btn" onClick={onClose}>My alerts</Link>
            </div>
            <p className="fine"><button className="lnk" style={{ padding: 0 }} onClick={() => setDone(null)}>Wrong email? Change it</button></p>
          </>
        )
      ) : (
        <form onSubmit={submit}>
          <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">🔔</div>
          <h2>Get these jobs by email</h2>
          <p className="c">We&apos;ll email you when new jobs match <b style={ink}>{pending?.name}</b>.</p>
          <label className="ea-lbl" htmlFor="ea-email">Your email</label>
          <div className="ea-form">
            <input id="ea-email" type="email" required autoComplete="email" inputMode="email" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} data-autofocus />
            <div className="ea-freq" role="radiogroup" aria-label="How often">
              {FREQS.map((f) => (
                <button type="button" role="radio" aria-checked={freq === f.value} key={f.value} className={`chip ${freq === f.value ? "on" : ""}`} onClick={() => setFreq(f.value)}>{f.label}</button>
              ))}
            </div>
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={hp} onChange={(e) => setHp(e.target.value)} />
            <button className="btn p" type="submit" disabled={busy}>{busy ? "Sending…" : "Email me jobs"}</button>
          </div>
          {err && <p className="ea-err" role="alert">{err}</p>}
          <p className="fine">
            Free, no account or password. Unsubscribe in one tap. Have an account?{" "}
            <Link className="lnk" style={{ padding: 0 }} href={`/login?mode=login&next=${encodeURIComponent(next)}`} onClick={() => pending && setPendingAlert(pending)}>Log in</Link>
          </p>
        </form>
      )}
    </Modal>
  );
}
