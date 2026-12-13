"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { JobCard } from "./JobCard";
import { JobDetail } from "./JobDetail";
import { Sheet } from "./Sheet";

/** /for-you: the signed-in person's best matches across every open job (AI matching). */
export function ForYouView() {
  const { user, authReady, hydrated, profile, profileReady } = useStore();
  const [onlyNew, setOnlyNew] = useState(false);
  const [state, setState] = useState<{ loading: boolean; jobs: Job[]; error?: string }>({ loading: true, jobs: [] });
  const [open, setOpen] = useState<Job | null>(null);
  const close = useCallback(() => setOpen(null), []);

  useEffect(() => {
    if (!profile) return;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fetch(`/api/matches?limit=50${onlyNew ? "&new=1" : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { jobs: Job[] }) => live && setState({ loading: false, jobs: d.jobs }))
      .catch(() => live && setState({ loading: false, jobs: [], error: "Couldn't load your matches. Try again in a minute." }));
    return () => {
      live = false;
    };
  }, [profile, onlyNew]);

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
          <p className="sub" style={{ margin: "0 auto 18px" }}>Add your resume and answer 3 quick questions. About a minute. Then every job gets a match %.</p>
          <div className="acts center">
            <Link href="/profile" className="btn p">Get started</Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="view">
      <h2>Your top matches</h2>
      <p className="sub">
        Every open job, ranked by how well it fits {profile.roles.length ? profile.roles.join(", ") : "you"} · {profile.level}
        {profile.setting ? ` · ${profile.setting}` : ""}
        {profile.minPay ? ` · $${profile.minPay}k+` : ""}. <Link href="/profile" className="lnk" style={{ padding: 0 }}>Edit</Link>
      </p>
      <div className="chips">
        <button className={`chip ${!onlyNew ? "on" : ""}`} aria-pressed={!onlyNew} onClick={() => setOnlyNew(false)}>Last 30 days</button>
        <button className={`chip ${onlyNew ? "on" : ""}`} aria-pressed={onlyNew} onClick={() => setOnlyNew(true)}>New today</button>
      </div>
      <div className="grid">
        {state.jobs.length ? (
          state.jobs.map((j) => <JobCard key={j.id} job={j} onOpen={() => setOpen(j)} />)
        ) : state.loading ? null : (
          <div className="empty">
            <b style={{ fontSize: "1.125rem" }}>{state.error ?? (onlyNew ? "No new matches today yet" : "No matches yet")}</b>
            {!state.error && <p className="c">New jobs arrive every 2 hours. Try more roles or fewer must-haves on <Link href="/profile" className="lnk" style={{ padding: 0 }}>your profile</Link>.</p>}
          </div>
        )}
      </div>
      {state.loading && <p className="c">Finding your matches…</p>}
      <Sheet open={!!open} onClose={close} label={open ? `Job at ${open.company.name}` : "Details"}>
        {open && <JobDetail job={open} onClose={close} />}
      </Sheet>
    </section>
  );
}
