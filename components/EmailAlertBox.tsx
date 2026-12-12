"use client";

// DESIGN MOCKUP ONLY (not wired up). One-step email alert sign-up shown to signed-out people.
// Variant "strip": full-width box above results. Variant "card": a card inside the results grid.
import { useState, type FormEvent } from "react";
import { Modal } from "./Modal";

interface Props {
  variant: "strip" | "card";
  searchName: string;
  newThisWeek: number;
  sentTo?: string;
}

export function EmailAlertBox({ variant, searchName, newThisWeek, sentTo: initial }: Props) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState(initial ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (email.includes("@")) setSentTo(email);
  };
  const all = searchName === "All tech jobs";
  const what = all ? "new tech jobs" : <>new <b className="ea-q">{searchName}</b> jobs</>;

  if (sentTo) {
    return (
      <div className={`ea ea-${variant} ea-sent`} role="status">
        <span className="ea-ic mint" aria-hidden="true">📬</span>
        <div className="ea-txt">
          <b className="ea-h">Check your inbox</b>
          <span className="ea-sub">
            Tap the link we sent to <b>{sentTo}</b> to confirm, and this alert is on. No account or password.
          </span>
        </div>
        <button className="lnk" onClick={() => setSentTo("")}>Use a different email</button>
      </div>
    );
  }

  return (
    <form className={`ea ea-${variant}`} onSubmit={submit}>
      <span className="ea-ic" aria-hidden="true">🔔</span>
      <div className="ea-txt">
        <b className="ea-h">Get {what} by email</b>
        <span className="ea-sub">
          {newThisWeek > 0 && <span className="ea-pill">{newThisWeek} new this week</span>}
          Free, no account needed. Unsubscribe in one tap.
        </span>
      </div>
      <div className="ea-form">
        <input type="email" required placeholder="you@email.com" aria-label="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn p" type="submit">Email me jobs</button>
      </div>
    </form>
  );
}

/** MOCKUP: what signed-out "Save as alert" opens instead of "Alerts need a free account". */
export function EmailAlertModal({ open, onClose, searchName, newThisWeek, sentTo: initial }: { open: boolean; onClose: () => void; searchName: string; newThisWeek: number; sentTo?: string }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState(initial ?? "");
  return (
    <Modal open={open} onClose={onClose} label="Get this search by email">
      <button className="x modal-x" onClick={onClose} aria-label="Close">×</button>
      {sentTo ? (
        <>
          <div className="modal-ic" aria-hidden="true">📬</div>
          <h2>Check your inbox</h2>
          <p className="c">We sent a link to <b style={{ color: "var(--ink)" }}>{sentTo}</b>. Tap it to confirm and your alert for <b style={{ color: "var(--ink)" }}>{searchName}</b> is on.</p>
          <ul className="perks sm">
            <li><span className="ic" style={{ background: "var(--sun)" }} aria-hidden="true">⏱</span>The link works for 24 hours</li>
            <li><span className="ic" style={{ background: "var(--lil)" }} aria-hidden="true">🔍</span>Not there? Check spam or Promotions</li>
          </ul>
          <div className="modal-acts">
            <button className="btn p" onClick={onClose} data-autofocus>Keep browsing</button>
          </div>
          <p className="fine"><button className="lnk" style={{ padding: 0 }} onClick={() => setSentTo("")}>Wrong email? Change it</button></p>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (email.includes("@")) setSentTo(email); }}>
          <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">🔔</div>
          <h2>Get these jobs by email</h2>
          <p className="c">We&apos;ll email you when new jobs match <b style={{ color: "var(--ink)" }}>{searchName}</b>.{newThisWeek > 0 && <> {newThisWeek} new ones showed up this week.</>}</p>
          <label className="ea-lbl" htmlFor="ea-m">Your email</label>
          <div className="ea-form ea-stack">
            <input id="ea-m" type="email" required placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} data-autofocus />
            <div className="ea-freq" role="group" aria-label="How often">
              {["Daily", "Instant", "Weekly"].map((f, i) => <button type="button" key={f} className={`chip ${i === 0 ? "on" : ""}`}>{f}</button>)}
            </div>
            <button className="btn p" type="submit">Email me jobs</button>
          </div>
          <p className="fine">Free, no account needed. We&apos;ll send one link to confirm it&apos;s you. Have an account? <a className="lnk" style={{ padding: 0 }} href="/login">Log in</a></p>
        </form>
      )}
    </Modal>
  );
}
