"use client";

import Link from "next/link";
import { useStore } from "@/lib/store";
import type { Filters } from "@/lib/types";
import { Modal } from "./Modal";

const PERKS = [
  { icon: "🔔", color: "var(--mint)", text: "New jobs that match this search, as they go live" },
  { icon: "⏱", color: "var(--sun)", text: "Instant, daily or weekly. You pick how often" },
  { icon: "✎", color: "var(--lil)", text: "Edit, pause or delete any alert in one tap" },
];

interface Props {
  /** The search the person tried to save, or null when the modal is closed. */
  pending: { name: string; filters: Filters } | null;
  onClose: () => void;
  /** Where to land after logging in. */
  next?: string;
}

/** Shown when a logged-out person taps "Save as alert". */
export function AlertGate({ pending, onClose, next = "/search" }: Props) {
  const { setPendingAlert } = useStore();
  const go = () => pending && setPendingAlert(pending);
  const href = (mode: "login" | "signup") => `/login?mode=${mode}&next=${encodeURIComponent(next)}`;

  return (
    <Modal open={!!pending} onClose={onClose} label="Log in to save alerts">
      <button className="x modal-x" onClick={onClose} aria-label="Close">×</button>
      <div className="modal-ic" aria-hidden="true">🔔</div>
      <h2>Alerts need a free account</h2>
      <p className="c">
        Log in and we&apos;ll watch this search for you
        {pending ? (
          <>
            : <b style={{ color: "var(--ink)" }}>{pending.name}</b>
          </>
        ) : null}
        .
      </p>
      <ul className="perks sm">
        {PERKS.map((p) => (
          <li key={p.text}>
            <span className="ic" style={{ background: p.color }} aria-hidden="true">{p.icon}</span>
            {p.text}
          </li>
        ))}
      </ul>
      <div className="modal-acts">
        <Link href={href("signup")} className="btn p" onClick={go} data-autofocus>Sign up free</Link>
        <Link href={href("login")} className="btn" onClick={go}>Log in</Link>
      </div>
      <p className="fine">
        Your search is kept and saved as an alert once you&apos;re in.{" "}
        <button className="lnk" style={{ padding: 0 }} onClick={onClose}>Not now</button>
      </p>
    </Modal>
  );
}
