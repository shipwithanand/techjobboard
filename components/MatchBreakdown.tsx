"use client";

import Link from "next/link";
import { useState } from "react";
import { matchWord } from "@/lib/ai-match";
import type { MatchResult } from "@/lib/types";

const ICON = { good: "✓", partial: "~", miss: "✕" } as const;

type Note = { fit: string[]; gaps: string[]; tip: string };

/** Match % breakdown on a job (AI matching), with "Why do I fit?" from the AI on request. */
export function MatchBreakdown({ m, jobId, resumeName }: { m: MatchResult; jobId: number; resumeName: string }) {
  return (
    <section className="box match-box">
      <div className="match-head">
        <div>
          <h3 style={{ margin: 0 }}>{m.score}% · {matchWord(m.score)}</h3>
          <p className="c" style={{ margin: 0 }}>
            Based on {resumeName ? `your profile (${resumeName})` : "your profile"}. <Link href="/profile" className="lnk" style={{ padding: 0 }}>Edit</Link>
          </p>
        </div>
      </div>

      <ul className="parts">
        {m.parts.map((p) => (
          <li key={p.key}>
            <span className={`pi ${p.status}`} aria-hidden="true">{ICON[p.status]}</span>
            <div className="pt">
              <div className="pl">
                <b>{p.label}</b>
                <span className="c">{Math.round(p.points)}/{p.max}</span>
              </div>
              <div className="bar" aria-hidden="true"><i style={{ width: `${(p.points / p.max) * 100}%` }} /></div>
              <div className="c pd">{p.detail}</div>
            </div>
          </li>
        ))}
      </ul>

      {(m.matchedSkills.length > 0 || m.missingSkills.length > 0) && (
        <div className="sk" style={{ marginTop: 10 }}>
          {m.matchedSkills.map((s) => <span key={s} className="have">✓ {s}</span>)}
          {m.matchedNice.map((s) => <span key={s} className="have soft">✓ {s}</span>)}
          {m.missingSkills.map((s) => <span key={s} className="miss">✕ {s}</span>)}
        </div>
      )}
      {m.missingSkills.length > 0 && (
        <p className="hint" style={{ margin: "8px 0 0" }}>
          Have {m.missingSkills.join(" or ")}? Add it on <Link href="/profile" className="lnk" style={{ padding: 0 }}>your profile</Link>.
        </p>
      )}
      {jobId > 0 && <FitNote jobId={jobId} />}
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
