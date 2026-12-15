"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FEEDBACK_MAX, FEEDBACK_MIN, type FeedbackKind } from "@/lib/feedback";
import { useStore } from "@/lib/store";
import { Modal } from "./Modal";

const KINDS: { id: FeedbackKind; icon: string; label: string; hint: string }[] = [
  { id: "idea", icon: "💡", label: "Feature idea", hint: "What would make finding a job easier for you?" },
  { id: "problem", icon: "🐞", label: "Something's wrong", hint: "What happened, and what did you expect? A broken link, a wrong salary, a closed job…" },
  { id: "other", icon: "💬", label: "Other", hint: "Anything on your mind." },
];

/** Floating "Feedback" button on every page, opening a short form. Notes are saved to the database. */
export function Feedback() {
  const path = usePathname();
  const { user } = useStore();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("idea");
  const [msg, setMsg] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"edit" | "sending" | "sent">("edit");
  const [error, setError] = useState("");
  const trap = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user?.email) setEmail((e) => e || user.email);
  }, [user?.email]);

  // Other parts of the page can open the form, e.g. "Something wrong? Tell us" on company pages.
  useEffect(() => {
    const show = (e: Event) => {
      const k = (e as CustomEvent<{ kind?: FeedbackKind }>).detail?.kind;
      if (k && KINDS.some((x) => x.id === k)) setKind(k);
      setOpen(true);
    };
    window.addEventListener("tjb:feedback", show);
    return () => window.removeEventListener("tjb:feedback", show);
  }, []);

  const k = KINDS.find((x) => x.id === kind)!;
  const close = () => {
    setOpen(false);
    setError("");
    if (state === "sent") {
      setState("edit");
      setMsg("");
      setKind("idea");
    }
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setState("sending");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, message: msg, email, page: location.pathname + location.search, website: trap.current?.value ?? "" }),
      });
      if (res.ok) return setState("sent");
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Couldn't send. Please try again.");
    } catch {
      setError("Couldn't send. Check your connection and try again.");
    }
    setState("edit");
  }

  return (
    <>
      <button className="fb-btn" onClick={() => setOpen(true)} aria-label="Send feedback">
        <span aria-hidden="true">💬</span>
        <span className="fb-label">Feedback</span>
      </button>
      <Modal open={open} onClose={close} label="Send feedback">
        <button className="x modal-x" onClick={close} aria-label="Close">×</button>
        {state === "sent" ? (
          <div className="sent">
            <div className="mail" aria-hidden="true">💌</div>
            <h2>Thanks, got it!</h2>
            <p className="c">We read every note. It helps decide what we build next.</p>
            <div className="modal-acts" style={{ marginTop: "1.25rem" }}>
              <button className="btn" onClick={close} data-autofocus>Close</button>
            </div>
          </div>
        ) : (
          <form onSubmit={send}>
            <div className="modal-ic" style={{ background: "var(--sun)" }} aria-hidden="true">💬</div>
            <h2>Help make TechJobBoard better</h2>
            <p className="c">Suggest a feature or tell us what&apos;s broken. It goes straight to the person who builds it.</p>
            <div className="fb-kinds" role="radiogroup" aria-label="Type">
              {KINDS.map((x) => (
                <button type="button" key={x.id} role="radio" aria-checked={kind === x.id} className={"chip" + (kind === x.id ? " on" : "")} onClick={() => setKind(x.id)}>
                  <span aria-hidden="true">{x.icon}</span> {x.label}
                </button>
              ))}
            </div>
            <label className="field-label" htmlFor="fb-msg">Your message</label>
            <textarea id="fb-msg" className="inp" rows={5} maxLength={FEEDBACK_MAX} required placeholder={k.hint} value={msg} onChange={(e) => setMsg(e.target.value)} data-autofocus />
            <label className="field-label" htmlFor="fb-email">
              Email <span className="fb-opt">optional, only if you want a reply</span>
            </label>
            <input id="fb-email" className="inp" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            {/* Honeypot: hidden from people, bots fill it in. */}
            <input ref={trap} className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" defaultValue="" />
            {error && <p className="err" role="alert">{error}</p>}
            <div className="modal-acts left">
              <button className="btn p" disabled={state === "sending" || msg.trim().length < FEEDBACK_MIN}>{state === "sending" ? "Sending…" : "Send feedback"}</button>
              <span className="fb-page">We&apos;ll include the page you&apos;re on: <b>{path}</b></span>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
