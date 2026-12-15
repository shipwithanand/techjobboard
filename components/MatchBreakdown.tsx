"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { matchWord, whyLine } from "@/lib/ai-match";
import { MatchBadge } from "./MatchBadge";
import type { MatchResult } from "@/lib/types";

const ICON = { good: "✓", partial: "~", miss: "✕" } as const;

type Note = { fit: string[]; gaps: string[]; tip: string };

/** Match % breakdown on a job (AI matching), with "Why do I fit?" from the AI on request. */
export function MatchBreakdown({ m, jobId, resumeName, tailor }: { m: MatchResult; jobId: number; resumeName: string; tailor?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const why = whyLine(m);
  return (
    <section className="box match-box mb-compact">
      <div className="match-head">
        <MatchBadge score={m.score} />
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0 }}>{matchWord(m.score)}</h3>
          {why && <p className={`mb-why ${m.cap ? "capped" : ""}`}>{why}</p>}
        </div>
      </div>

      {(m.matchedSkills.length > 0 || m.missingSkills.length > 0 || m.matchedNice.length > 0) && (
        <div className="sk">
          {m.matchedSkills.map((s) => <span key={s} className="have">✓ {s}</span>)}
          {m.matchedNice.map((s) => <span key={s} className="have soft">✓ {s}</span>)}
          {m.missingSkills.map((s) => <span key={s} className="miss">✕ {s}</span>)}
        </div>
      )}

      {m.cap && (
        <p className="mb-cap" role="note">
          <span className="pi miss" aria-hidden="true">✕</span>
          <span>
            <b>Capped at {m.cap.max}%</b>: {m.cap.reasons.join("; ").replace(/^./, (c) => c.toLowerCase())}.
            {m.total != null && <span className="c"> Without that it would be {m.total}%.</span>}
          </span>
        </p>
      )}

      {open && (
        <ul className="mb-parts">
          {m.parts.map((p) => (
            <li key={p.key} title={p.detail}>
              <span className={`pi ${p.status}`} aria-hidden="true">{ICON[p.status]}</span>
              <b>{p.label}</b>
              <span className="c pd">{p.detail}</span>
              <span className="bar" aria-hidden="true"><i style={{ width: `${(p.points / p.max) * 100}%` }} /></span>
              <span className="c">{Math.round(p.points)}/{p.max}</span>
            </li>
          ))}
        </ul>
      )}
      {open && m.missingSkills.length > 0 && (
        <p className="hint" style={{ margin: "6px 0 0" }}>
          Have {m.missingSkills.join(" or ")}? Add it on <Link href="/profile" className="lnk" style={{ padding: 0 }}>your profile</Link>.
        </p>
      )}

      <div className="mb-actions">
        {tailor}
        {jobId > 0 && <FitNote jobId={jobId} />}
        <button className="lnk" style={{ padding: 0 }} onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Hide how it's scored" : "How it's scored"}
        </button>
        <span className="c mb-from">
          From {resumeName || "your profile"} · <Link href="/profile" className="lnk" style={{ padding: 0 }}>Edit</Link>
        </span>
      </div>
    </section>
  );
}

function FitNote({ jobId }: { jobId: number }) {
  const [state, setState] = useState<{ busy?: boolean; note?: Note; error?: string }>({});
  const ask = async () => {
    setState({ busy: true });
    try {
      const res = await fetch("/api/matches/fit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "The AI couldn't answer just now.");
      setState({ note: d as Note });
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : "The AI couldn't answer just now." });
    }
  };
  if (state.note) {
    const n = state.note;
    return (
      <div className="fit-note">
        {n.fit.length > 0 && (
          <>
            <h4>Why you fit</h4>
            <ul>{n.fit.map((x) => <li key={x}>✓ {x}</li>)}</ul>
          </>
        )}
        {n.gaps.length > 0 && (
          <>
            <h4>What&apos;s missing</h4>
            <ul>{n.gaps.map((x) => <li key={x}>✕ {x}</li>)}</ul>
          </>
        )}
        {n.tip && <p className="hint" style={{ margin: "8px 0 0" }}>💡 {n.tip}</p>}
        <p className="c" style={{ margin: "6px 0 0", fontSize: "0.75rem" }}>Written by AI from your profile and the posting. Check it before you rely on it.</p>
      </div>
    );
  }
  return (
    <div className="fit-note">
      <button className="btn sm" onClick={ask} disabled={state.busy}>{state.busy ? "Asking the AI…" : "✨ Why do I fit? Ask AI"}</button>
      {state.error && <p className="err" role="alert" style={{ margin: "8px 0 0" }}>{state.error}</p>}
    </div>
  );
}

export function MatchPrompt({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="box match-prompt">
      <h3>{signedIn ? "How well do you match?" : "🔒 Log in to see your match"}</h3>
      <p className="c" style={{ margin: "0 0 10px" }}>
        {signedIn
          ? "Add your resume (about a minute) and every job gets a match %, with what fits and what's missing."
          : "Free members add their resume once and get a match % on every job, plus their top 10 new matches each morning."}
      </p>
      {signedIn ? (
        <Link href="/profile" className="btn sm p">Set up my matches</Link>
      ) : (
        <Link href="/login?next=/profile" className="btn sm p">Log in to see your match</Link>
      )}
    </section>
  );
}
