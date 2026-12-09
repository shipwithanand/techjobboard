"use client";

import Link from "next/link";
import { matchWord } from "@/lib/match";
import type { MatchResult } from "@/lib/types";

const ICON = { good: "✓", partial: "~", miss: "✕" } as const;

export function MatchBreakdown({ m, fileName }: { m: MatchResult; fileName: string }) {
  return (
    <section className="box match-box">
      <div className="match-head">
        <div>
          <h3 style={{ margin: 0 }}>{m.score}% · {matchWord(m.score)}</h3>
          <p className="c" style={{ margin: 0 }}>
            Based on {fileName}. <Link href="/resume" className="lnk" style={{ padding: 0 }}>Edit</Link>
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
          Have {m.missingSkills.join(" or ")} but it&apos;s not in your resume? Add it on your <Link href="/resume" className="lnk" style={{ padding: 0 }}>resume page</Link>.
        </p>
      )}
    </section>
  );
}

export function MatchPrompt({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="box match-prompt">
      <h3>{signedIn ? "How well do you match?" : "🔒 Log in to see your match"}</h3>
      <p className="c" style={{ margin: "0 0 10px" }}>
        {signedIn
          ? "Add your resume and we'll score every job on skills, level, location and pay. It stays on your device."
          : "Free members can add a resume and get a match % on every job, based on skills, level, location and pay."}
      </p>
      {signedIn ? (
        <Link href="/resume" className="btn sm p">Add my resume</Link>
      ) : (
        <Link href="/login?next=/resume" className="btn sm p">Log in to see your match</Link>
      )}
    </section>
  );
}
