"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ago, emptyFilters, payRange } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import { toSearchParams } from "@/lib/search-params";
import { createGuestAlert, lastAlertEmail } from "@/lib/guest-alerts";
import { jobPath } from "@/lib/job-url";
import { useStore } from "@/lib/store";
import type { Filters, Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";

/** "What do you do?" One tap = that kind of job. Each maps to a plain search filter. */
const ROLES: { id: string; label: string; apply: (f: Filters) => Filters }[] = [
  { id: "all", label: "Anything tech", apply: (f) => f },
  { id: "backend", label: "Backend", apply: (f) => ({ ...f, families: ["Backend"] }) },
  { id: "frontend", label: "Frontend", apply: (f) => ({ ...f, families: ["Frontend"] }) },
  { id: "fullstack", label: "Full-stack", apply: (f) => ({ ...f, families: ["Full-stack"] }) },
  { id: "data", label: "Data", apply: (f) => ({ ...f, families: ["Data"] }) },
  { id: "ml", label: "ML / AI", apply: (f) => ({ ...f, families: ["ML / AI"] }) },
  { id: "mobile", label: "Mobile", apply: (f) => ({ ...f, families: ["Mobile"] }) },
  { id: "infra", label: "Infra / SRE", apply: (f) => ({ ...f, families: ["Infra / SRE"] }) },
  { id: "security", label: "Security", apply: (f) => ({ ...f, families: ["Security"] }) },
  { id: "newgrad", label: "New grad", apply: (f) => ({ ...f, level: "New grad" }) },
];

const SHOW = 6;
const ROLE_KEY = "tjb-first-role";

/**
 * The home page's answer to "what's in it for me?": pick what you do, see the newest jobs for it
 * right here (no page change, no sign-up), then one email box to get them every morning.
 */
export function FirstJobs({ latest }: { latest: Job[] }) {
  const { user } = useStore();
  const [role, setRole] = useState("all");
  const [remote, setRemote] = useState(false);
  const [jobs, setJobs] = useState<Job[]>(latest.slice(0, SHOW));
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  const r = ROLES.find((x) => x.id === role) ?? ROLES[0];
  const filters: Filters = (() => {
    const f = r.apply(emptyFilters());
    return remote ? { ...f, setting: "Remote" } : f;
  })();
  const name = [r.id === "all" ? "Tech" : r.label, remote ? "Remote" : ""].filter(Boolean).join(" · ");

  // Remember the pick so a returning visitor lands on their own list.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ROLE_KEY) ?? "null");
      if (saved?.role && ROLES.some((x) => x.id === saved.role)) {
        setRole(saved.role);
        setRemote(!!saved.remote);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(ROLE_KEY, JSON.stringify({ role, remote })); } catch { /* ignore */ }
    if (role === "all" && !remote) {
      setJobs(latest.slice(0, SHOW));
      setTotal(null);
      return;
    }
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setLoading(true);
    const qs = toSearchParams(filters, [], "new", SHOW).toString();
    fetch(`/api/jobs?${qs}`, { signal: c.signal })
      .then((res) => res.json())
      .then((d) => { setJobs(d.jobs ?? []); setTotal(d.total ?? null); })
      .catch(() => {})
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, remote]);

  return (
    <section className="fj" aria-labelledby="fj-h">
      <div className="fj-ask">
        <h2 id="fj-h">What do you do?</h2>
        <div className="fj-chips" role="group" aria-label="Kind of job">
          {ROLES.map((x) => (
            <button key={x.id} className={`chip ${role === x.id ? "on" : ""}`} aria-pressed={role === x.id} onClick={() => setRole(x.id)}>{x.label}</button>
          ))}
          <button className={`chip fj-remote ${remote ? "on" : ""}`} aria-pressed={remote} onClick={() => setRemote(!remote)}>
            {remote ? "✓ " : ""}Remote only
          </button>
        </div>
      </div>

      <div className={`fj-panel ${loading ? "busy" : ""}`}>
        <div className="fj-head">
          <b><span className="fj-live" aria-hidden="true" />Newest {r.id === "all" ? "tech" : r.label} jobs{remote ? ", remote" : ""}</b>
          <span className="c">Updated through the day</span>
        </div>
        <ul className="fj-list">
          {jobs.map((j) => (
            <li key={j.id}>
              <Link href={jobPath(j)} prefetch={false} className="fj-row">
                <CompanyLogo company={j.company} />
                <span className="fj-main">
                  <b>{j.title}</b>
                  <span className="c">{j.company.name} · {j.location}</span>
                </span>
                <span className={`pay ${j.pay ? "" : "none"}`}>{payRange(j.pay)}</span>
                <span className="fj-meta">
                  <span className={j.postedHoursAgo <= 6 ? "fj-fresh" : ""}>{ago(j.postedHoursAgo)}</span>
                  <span className="fj-direct">✓ Direct<span className="fj-long"> from company</span></span>
                </span>
              </Link>
            </li>
          ))}
          {!jobs.length && !loading && <li className="c fj-empty">No new {r.label} jobs in the last few days. Try another one.</li>}
        </ul>
        <Link href={searchHref(filters)} className="fj-all">
          See all {total != null ? `${total.toLocaleString()} ` : ""}{r.id === "all" ? "" : `${r.label} `}{remote ? "remote " : ""}jobs →
        </Link>
        {!user && <DailyEmail name={name} filters={filters} />}
      </div>
    </section>
  );
}

/** One field, one button: the daily email for exactly this list. On the moment it's sent. */
export function DailyEmail({ name, filters, compact = false }: { name: string; filters: Filters; compact?: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  useEffect(() => setEmail(lastAlertEmail()), []);
  useEffect(() => { setDone(""); setErr(""); }, [name]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await createGuestAlert({ email, name, filters, frequency: "Daily digest" });
      setDone(r.alert.email);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <p className={`fj-mail done ${compact ? "compact" : ""}`}>🎉 Done. New <b>{name}</b> jobs go to <b>{done}</b> each morning. One-tap unsubscribe in every email.</p>;
  }
  return (
    <form className={`fj-mail ${compact ? "compact" : ""}`} onSubmit={submit}>
      <label htmlFor={compact ? "fj-mail-s" : "fj-mail"}>📬 Get new <b>{name}</b> jobs by email every morning. Free, no account.</label>
      <div className="fj-mail-row">
        <input id={compact ? "fj-mail-s" : "fj-mail"} type="email" required placeholder="you@email.com" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn p" type="submit" disabled={busy}>{busy ? "Saving…" : "Email me"}</button>
      </div>
      {err && <span className="err">{err}</span>}
    </form>
  );
}
