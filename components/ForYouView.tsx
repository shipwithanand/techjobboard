"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { WEIGHTS, avoidedSkills, skillKey, whyLine } from "@/lib/ai-match";
import { ago, payRange } from "@/lib/filters";
import { CHECKED_OFTEN } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import { track } from "@/lib/track";
import type { Job, Profile } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { JobDetail } from "./JobDetail";
import { MatchBadge } from "./MatchBadge";
import { MatchProfileCard } from "./MatchProfileCard";
import { Sheet } from "./Sheet";

type Verdict = "like" | "dislike";
type Reason = "level" | "stack" | "location" | "pay" | "company" | "other";

interface Matches {
  loading: boolean;
  jobs: Job[];
  scores: Record<number, number>;
  close: number[];
  error?: string;
}

const CHIPS = [
  { id: "all", label: "All", test: () => true },
  { id: "new", label: "New today", test: (j: Job) => j.postedHoursAgo <= 24 },
  { id: "great", label: "Great match", test: (j: Job, s: number) => s >= 75 },
  { id: "remote", label: "Remote", test: (j: Job) => j.setting === "Remote" },
  { id: "liked", label: "Liked", test: (_j: Job, _s: number, liked: boolean) => liked },
] as const;

const REASONS: { id: Reason; label: string }[] = [
  { id: "level", label: "Wrong level" },
  { id: "stack", label: "Wrong stack" },
  { id: "location", label: "Wrong place" },
  { id: "pay", label: "Pay too low" },
  { id: "company", label: "Not this company" },
  { id: "other", label: "Something else" },
];

async function sendFeedback(body: { jobId: number; verdict: Verdict | null; reason?: Reason; avoid?: string[]; minPay?: number }) {
  const res = await fetch("/api/matches/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as { avoidSkills?: string[]; minPay?: number };
}

/**
 * /for-you: the signed-in person's best matches across every open job (AI matching), laid out like
 * company pages: rows on the left, what matching works from on the right. Each row says in one line
 * why it fits, and takes "More like this" / "Not for me" (with a one-tap reason that can fix the profile).
 */
export function ForYouView() {
  const { user, authReady, hydrated, profile, profileReady, matchFor, hideCompany, patchProfile, showToast } = useStore();
  const [m, setM] = useState<Matches>({ loading: true, jobs: [], scores: {}, close: [] });
  const [verdicts, setVerdicts] = useState<Record<number, Verdict>>({});
  const [chip, setChip] = useState<(typeof CHIPS)[number]["id"]>("all");
  const [open, setOpen] = useState<Job | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const [counts, setCounts] = useState({ like: 0, dislike: 0 });
  const hasProfile = !!profile;

  useEffect(() => {
    if (!hasProfile) return;
    let live = true;
    fetch("/api/matches?limit=100", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { jobs: Job[]; scores: Record<number, number>; close?: number[]; liked?: number[] }) => {
        if (!live) return;
        setM({ loading: false, jobs: d.jobs, scores: d.scores, close: d.close ?? [] });
        setVerdicts(Object.fromEntries((d.liked ?? []).map((id) => [id, "like" as Verdict])));
      })
      .catch(() => live && setM({ loading: false, jobs: [], scores: {}, close: [], error: "Couldn't load your matches. Try again in a minute." }));
    return () => {
      live = false;
    };
  }, [hasProfile]);

  // Jobs that a later answer ruled out (a stack to skip, a higher minimum) drop off right away.
  const visible = useMemo(
    () => (profile ? m.jobs.filter((j) => !avoidedSkills(j, profile).length && !(profile.minPay && j.pay && j.pay[1] < profile.minPay)) : m.jobs),
    [m.jobs, profile],
  );

  if (hydrated && authReady && !user) {
    return (
      <section className="view">
        <div className="gate">
          <div className="drop-ic" aria-hidden="true">⭐</div>
          <h2>Your best job matches, in one place</h2>
          <p className="sub" style={{ margin: "0 auto 18px" }}>Free for members. Add your resume once and we rank every open job by how well it fits you.</p>
          <div className="acts center">
            <Link href="/login?next=/profile" className="btn p">Log in or sign up free</Link>
            <Link href="/search" className="btn">Keep browsing</Link>
          </div>
        </div>
      </section>
    );
  }
  if (!profileReady) return <section className="view"><p className="c">Loading…</p></section>;
  if (!profile) {
    return (
      <section className="view">
        <div className="gate">
          <div className="drop-ic" aria-hidden="true">✨</div>
          <h2>Set up your matches</h2>
          <p className="sub" style={{ margin: "0 auto 18px" }}>Add your resume and answer a few quick questions. About a minute. Then every job gets a match %.</p>
          <div className="acts center">
            <Link href="/profile" className="btn p">Get started</Link>
          </div>
        </div>
      </section>
    );
  }

  const score = (j: Job) => m.scores[j.id] ?? matchFor(j)?.score ?? 0;
  const test = CHIPS.find((c) => c.id === chip)!.test;
  const list = visible.filter((j) => test(j, score(j), verdicts[j.id] === "like"));
  const newToday = visible.filter((j) => j.postedHoursAgo <= 24).length;
  const great = visible.filter((j) => score(j) >= 75).length;

  const react = async (job: Job, verdict: Verdict | null, extra: { reason?: Reason; avoid?: string[]; minPay?: number } = {}) => {
    const before = verdicts[job.id];
    setVerdicts((v) => {
      const n = { ...v };
      if (verdict) n[job.id] = verdict;
      else delete n[job.id];
      return n;
    });
    if (verdict) setCounts((c) => ({ ...c, [verdict]: c[verdict] + 1 }));
    try {
      const r = await sendFeedback({ jobId: job.id, verdict, ...extra });
      if (r.avoidSkills || r.minPay) patchProfile({ ...(r.avoidSkills ? { avoidSkills: r.avoidSkills } : {}), ...(r.minPay ? { minPay: r.minPay } : {}) });
      if (extra.reason === "company") hideCompany(job.company.id);
      track(verdict === "like" ? "match_like" : verdict === "dislike" ? "match_dislike" : "match_undo", { jobId: job.id, company: job.company.id });
    } catch {
      setVerdicts((v) => ({ ...v, ...(before ? { [job.id]: before } : {}) }));
      showToast("Couldn't save that. Try again.");
    }
  };

  return (
    <section className="view fy-page">
      <header className="lp-head fy-head">
        <div className="lp-top">
          <div className="lp-intro">
            <h1 className="dt">Your top matches</h1>
            <p className="lp-stats">
              <span><b>{visible.length}</b> matches</span>
              <span><b>{newToday}</b> new today</span>
              <span><b>{great}</b> great (75%+)</span>
            </p>
          </div>
          <div className="lp-acts">
            <Link href="/profile" className="btn">Edit profile</Link>
          </div>
        </div>
      </header>
      <div className="lp-grid fy-grid">
        <div className="lp-main">
          <div className="lp-chips cp-chips" role="group" aria-label="Narrow your matches">
            {CHIPS.map((c) => {
              const n = visible.filter((j) => c.test(j, score(j), verdicts[j.id] === "like")).length;
              if (c.id === "liked" && !n) return null;
              return (
                <button key={c.id} type="button" className={`chip ${c.id === chip ? "on" : ""}`} aria-pressed={c.id === chip} onClick={() => setChip(c.id)}>
                  {c.label}<span className="n">{n}</span>
                </button>
              );
            })}
          </div>
          {list.length ? (
            <ul className="rows fy-rows">
              {list.map((j) => (
                <MatchRow
                  key={j.id}
                  job={j}
                  score={score(j)}
                  why={(() => { const r = matchFor(j); return r ? whyLine(r) : ""; })()}
                  closeToWork={m.close.includes(j.id)}
                  verdict={verdicts[j.id]}
                  profile={profile}
                  onOpen={() => setOpen(j)}
                  onReact={(v, extra) => react(j, v, extra)}
                />
              ))}
            </ul>
          ) : m.loading ? (
            <p className="c">Finding your matches…</p>
          ) : (
            <div className="empty box">
              <b style={{ fontSize: "1.125rem" }}>{m.error ?? (chip === "all" ? "No matches yet" : "Nothing here right now")}</b>
              {!m.error && <p className="c">New jobs arrive {CHECKED_OFTEN}. Try more roles or fewer must-haves on <Link href="/profile" className="lnk" style={{ padding: 0 }}>your profile</Link>.</p>}
            </div>
          )}
        </div>
        <aside className="lp-aside fy-aside">
          <MatchProfileCard profile={profile} title="Matching on" edit />
          <section className="box lp-side fy-teach">
            <h2 className="bh">Make it sharper</h2>
            <p className="c">Tap <b>👍</b> on jobs you&apos;d want more of and <b>Not for me</b> on misses. Each answer moves what comes first.</p>
            {counts.like + counts.dislike > 0 && (
              <p className="fy-count"><b>{counts.like}</b> liked · <b>{counts.dislike}</b> not for me, this visit</p>
            )}
          </section>
          <section className="box lp-side">
            <h2 className="bh">How the % works</h2>
            <ul className="fy-weights">
              {([["Must-have skills", WEIGHTS.skills], ["Role", WEIGHTS.role], ["Experience", WEIGHTS.level], ["Where", WEIGHTS.location], ["Pay", WEIGHTS.pay], ["Nice-to-haves", WEIGHTS.nice]] as const).map(([label, w]) => (
                <li key={label}>
                  <span>{label}</span>
                  <span className="fy-bar" aria-hidden="true"><span style={{ width: `${(w / WEIGHTS.skills) * 100}%` }} /></span>
                  <span className="c">{w}</span>
                </li>
              ))}
            </ul>
            <p className="hint">Jobs closest to the work you do (and the jobs you like) come first among equal scores.</p>
          </section>
        </aside>
      </div>
      <Sheet open={!!open} onClose={close} label={open ? `Job at ${open.company.name}` : "Details"}>
        {open && <JobDetail job={open} onClose={close} />}
      </Sheet>
    </section>
  );
}

const PAY_STEPS = [80, 100, 120, 150, 180, 200, 250, 300];

function MatchRow({
  job,
  score,
  why,
  closeToWork,
  verdict,
  profile,
  onOpen,
  onReact,
}: {
  job: Job;
  score: number;
  why: string;
  closeToWork: boolean;
  verdict?: Verdict;
  profile: Profile;
  onOpen: () => void;
  onReact: (v: Verdict | null, extra?: { reason?: Reason; avoid?: string[]; minPay?: number }) => void;
}) {
  const [asking, setAsking] = useState<null | "why" | "stack" | "pay">(null);
  const [pick, setPick] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const where = job.setting === "Remote" ? "Remote" : `${job.location} · ${job.setting}`;

  if (verdict === "dislike") {
    return (
      <li className="row fy-gone">
        <span className="c">
          Hidden <b>{job.title}</b> at {job.company.name}. {note}
        </span>
        <button type="button" className="lnk" onClick={() => { setNote(""); onReact(null); }}>Undo</button>
      </li>
    );
  }

  // Only offer to skip skills they don't already list as their own.
  const mine = new Set(profile.skills.map(skillKey));
  const strange = job.mustHave.filter((s) => !mine.has(skillKey(s)));
  const payOptions = PAY_STEPS.filter((p) => p > profile.minPay && (!job.pay || p > job.pay[1])).slice(0, 3);
  const choose = (r: Reason) => {
    if (r === "stack" && strange.length) return setAsking("stack");
    if (r === "pay" && payOptions.length) return setAsking("pay");
    setAsking(null);
    setNote(r === "company" ? `${job.company.name} is hidden everywhere.` : "We'll show fewer like it.");
    onReact("dislike", { reason: r });
  };

  return (
    <li className={`row fy-row ${asking ? "asking" : ""}`}>
      <div className="fy-line">
        <button type="button" className="row-body fy-body" onClick={onOpen}>
          <MatchBadge score={score} />
          <CompanyLogo company={job.company} />
          <span className="row-main">
            <b className="row-title">
              {job.title}
              {job.postedHoursAgo <= 24 && <span className="new">NEW</span>}
            </b>
            <span className="c">{job.company.name} · {where}</span>
            {job.pay && <span className="lp-mpay">{payRange(job.pay)} · {ago(job.postedHoursAgo)}</span>}
            {(why || closeToWork) && (
              <span className="fy-why">
                {closeToWork && <span className="fy-close">Close to your work</span>}
                {why}
              </span>
            )}
          </span>
          <span className={`pay row-pay ${job.pay ? "" : "none"}`}>{job.pay ? payRange(job.pay) : "—"}</span>
          <span className="c row-age">{ago(job.postedHoursAgo)}</span>
        </button>
        <div className="fy-acts">
          <button
            type="button"
            className={`fy-like ${verdict === "like" ? "on" : ""}`}
            aria-pressed={verdict === "like"}
            aria-label="More like this"
            title="More like this"
            onClick={() => onReact(verdict === "like" ? null : "like")}
          >
            👍
          </button>
          <button type="button" className="fy-no" aria-expanded={!!asking} onClick={() => setAsking(asking ? null : "why")}>
            Not for me
          </button>
        </div>
      </div>
      {asking === "why" && (
        <div className="fy-ask" role="group" aria-label="Why not?">
          <span className="fy-q">What&apos;s off?</span>
          {REASONS.map((r) => (
            <button key={r.id} type="button" className="opt" onClick={() => choose(r.id)}>{r.label}</button>
          ))}
        </div>
      )}
      {asking === "stack" && (
        <div className="fy-ask" role="group" aria-label="Skills to skip">
          <span className="fy-q">Skip jobs that need:</span>
          {strange.map((s) => (
            <button key={s} type="button" className={`opt ${pick.includes(s) ? "ex" : ""}`} aria-pressed={pick.includes(s)} onClick={() => setPick(pick.includes(s) ? pick.filter((x) => x !== s) : [...pick, s])}>{s}</button>
          ))}
          <button
            type="button"
            className="btn sm p"
            onClick={() => {
              setAsking(null);
              setNote(pick.length ? `Skipping ${pick.join(", ")} from now on.` : "We'll show fewer like it.");
              onReact("dislike", { reason: "stack", avoid: pick });
            }}
          >
            {pick.length ? "Skip these" : "Just hide this job"}
          </button>
        </div>
      )}
      {asking === "pay" && (
        <div className="fy-ask" role="group" aria-label="New minimum pay">
          <span className="fy-q">Only show jobs paying at least:</span>
          {payOptions.map((p) => (
            <button
              key={p}
              type="button"
              className="opt"
              onClick={() => {
                setAsking(null);
                setNote(`Minimum pay is now $${p}k.`);
                onReact("dislike", { reason: "pay", minPay: p });
              }}
            >
              ${p}k
            </button>
          ))}
          <button type="button" className="btn sm" onClick={() => { setAsking(null); setNote("We'll show fewer like it."); onReact("dislike", { reason: "pay" }); }}>Just hide this job</button>
        </div>
      )}
    </li>
  );
}
