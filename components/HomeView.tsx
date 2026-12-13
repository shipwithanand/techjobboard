"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ago, emptyFilters, payRange } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import { jobPath } from "@/lib/job-url";
import { useStore } from "@/lib/store";
import { CONTACT_EMAIL } from "@/lib/contact";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";

const POPULAR = ["Remote Go backend", "Senior React frontend", "New grad", "ML / AI", "Rust", "Infra / SRE remote"];
const SOURCES = ["Greenhouse", "Lever", "Ashby", "Workable", "SmartRecruiters", "Workday", "Gem", "Rippling", "Recruitee", "iCIMS", "Eightfold", "Oracle", "BambooHR", "Jobvite"];

const WHY = [
  { color: "var(--sun)", icon: "🏢", title: "Straight from the company", body: "Every job comes from the employer's own hiring system. No agencies, no reposts, no “promoted” listings." },
  { color: "var(--mint)", icon: "✓", title: "Fresh and checked", body: "We re-check each job every couple of hours and show when we last saw it live, so you don't apply to ghosts." },
  { color: "var(--lil)", icon: "</>", title: "Made for tech", body: "Filter by stack (include and exclude), level, pay, company stage, visa sponsorship and job type." },
];

const FEATURES = [
  { title: "Search like you talk", body: "Type “senior go backend remote 150k” and we turn it into filters you can tweak." },
  { title: "Track every application", body: "Saved, Applied, Interviewing, Offer, Ghosted. We nudge you after 21 days of silence." },
  { title: "Alerts that are actually fast", body: "Get new matches within about an hour, or a daily digest at 7:30 AM." },
];

/**
 * "Just posted" jobs sliding slowly from right to left in an endless loop.
 * The list is drawn twice so the loop has no gap; the copy is hidden from screen readers.
 * Pauses while hovered or focused; people who ask for less motion get a plain swipeable row.
 */
function JobTicker({ jobs }: { jobs: Job[] }) {
  if (!jobs.length) return null;
  const card = (j: Job, copy: boolean) => (
    <Link key={`${copy ? "b" : "a"}${j.id}`} href={jobPath(j)} className="card mini" tabIndex={copy ? -1 : undefined}>
      <CompanyLogo company={j.company} />
      <div className="t">{j.title}</div>
      <div className="c">{j.company.name} · {j.location}</div>
      <div className={`pay ${j.pay ? "" : "none"}`}>{payRange(j.pay)}</div>
      <div className="f"><span className="dot" />Posted {ago(j.postedHoursAgo)}</div>
    </Link>
  );
  return (
    <div className="ticker" aria-label="Just posted jobs">
      <div className="ticker-track" style={{ animationDuration: `${jobs.length * 5}s` }}>
        <div className="ticker-set">{jobs.map((j) => card(j, false))}</div>
        <div className="ticker-set" aria-hidden="true">{jobs.map((j) => card(j, true))}</div>
      </div>
    </div>
  );
}

export interface HomeStats {
  openJobs: number;
  newToday: number;
  companies: number;
  source: "db" | "sample";
}

export type BrowseGroup = { title: string; links: { href: string; label: string; jobs: number }[] };

export function HomeView({ stats, latest, browse = [] }: { stats: HomeStats; latest: Job[]; browse?: BrowseGroup[] }) {
  const router = useRouter();
  const { runQuery } = useStore();
  const [text, setText] = useState("");

  const go = (q: string) => {
    runQuery(q);
    router.push("/search");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(text);
  };

  return (
    <div className="home">
      <section className="hero">
        <p className="eyebrow">Free for job seekers. Always.</p>
        <h1 className="hero-title">
          Tech jobs straight from <mark>the company.</mark>
        </h1>
        <p className="hero-sub">
          We pull open roles directly from employers&apos; hiring systems, check they&apos;re still live, and make them easy to search. No recruiters, no reposts, no sign-up to browse.
        </p>

        <form className="pillbar hero-pill" role="search" onSubmit={submit}>
          <div className="pf grow">
            <label htmlFor="hq">Role, skill or company</label>
            <input id="hq" placeholder="e.g. senior go backend remote" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button className="go" type="submit">Find jobs</button>
        </form>

        <div className="popular">
          <span className="c">Popular:</span>
          {POPULAR.map((p) => (
            <button key={p} className="chip" onClick={() => go(p)}>{p}</button>
          ))}
        </div>

        <div className="stats" aria-label={stats.source === "sample" ? "Sample numbers" : "Live numbers"}>
          <div><b>{stats.openJobs.toLocaleString()}</b><span>open tech jobs</span></div>
          <Link href={searchHref({ ...emptyFilters(), postedWithinHours: 24 })} className="stat-new" title="See jobs posted in the last 24 hours">
            <b>{stats.newToday.toLocaleString()}</b><span>new jobs today</span>
          </Link>
          <div><b>{stats.companies.toLocaleString()}</b><span>companies</span></div>
          <div><b>2 h</b><span>max time between checks</span></div>
        </div>
      </section>

      <section className="why">
        {WHY.map((w) => (
          <article key={w.title} className="why-card">
            <div className="why-icon" style={{ background: w.color }} aria-hidden="true">{w.icon}</div>
            <h2>{w.title}</h2>
            <p>{w.body}</p>
          </article>
        ))}
      </section>

      <section className="sources">
        <h2>Pulled live from the systems companies hire with</h2>
        <div className="opts center">
          {SOURCES.map((s) => <span key={s} className="src">{s}</span>)}
        </div>
      </section>

      <section>
        <div className="rh">
          <h2 style={{ margin: 0 }}>Just posted</h2>
          <span><Link href="/companies" className="lnk">Companies</Link> <Link href="/search" className="lnk" onClick={() => runQuery("")}>See all jobs →</Link></span>
        </div>
        <JobTicker jobs={latest} />
      </section>

      <section className="features">
        {FEATURES.map((f, i) => (
          <div key={f.title} className="feature">
            <span className="num">{i + 1}</span>
            <div>
              <h3>{f.title}</h3>
              <p className="c">{f.body}</p>
            </div>
          </div>
        ))}
      </section>

      {browse.some((g) => g.links.length) && (
        <section className="browse">
          <div className="rh">
            <h2 style={{ margin: 0 }}>Browse tech jobs</h2>
            <Link href="/tech-jobs" className="lnk">All searches →</Link>
          </div>
          <div className="browse-cols">
            {browse.filter((g) => g.links.length).map((g) => (
              <div key={g.title}>
                <h3>{g.title}</h3>
                <ul>
                  {g.links.map((x) => (
                    <li key={x.href}><Link href={x.href}>{x.label}</Link> <span className="c">{x.jobs.toLocaleString()}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="cta">
        <h2>Start searching. No account needed.</h2>
        <p>Make a free account only when you want to save jobs, track applications or get alerts.</p>
        <div className="acts center">
          <Link href="/search" className="btn p" onClick={() => runQuery("")}>Browse all jobs</Link>
          <Link href="/companies" className="btn">Browse companies</Link>
          <Link href="/login" className="btn">Create free account</Link>
        </div>
      </section>

      <footer className="site-footer">
        <span><b>techjobboard</b>{stats.source === "sample" ? " · Sample data for now" : ""}</span>
        <span className="c">
          <a href={`mailto:${CONTACT_EMAIL}`}>Contact: {CONTACT_EMAIL}</a>
        </span>
      </footer>
    </div>
  );
}
