"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ago, emptyFilters, payRange } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import { jobPath } from "@/lib/job-url";
import { FEATURES as FLAGS } from "@/lib/features";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";
import { NearYouRow } from "./NearMe";

const POPULAR = ["Remote Go backend", "Senior React frontend", "New grad", "ML / AI", "Rust", "Infra / SRE remote"];

const WHY = [
  { color: "var(--sun)", icon: "🏢", title: "Straight from the company", body: "Every job is posted by the employer itself. No agencies, no reposts, no “promoted” listings." },
  { color: "var(--mint)", icon: "✓", title: "Fresh and checked", body: "We keep checking that each job is still open and show when we last saw it live, so you don't apply to ghosts." },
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
    <Link key={`${copy ? "b" : "a"}${j.id}`} href={jobPath(j)} prefetch={false} className="card mini" tabIndex={copy ? -1 : undefined}>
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

/** A few made-up rows for the match card's little picture. */
const DEMO_MATCHES = [
  { score: 94, tone: "great", title: "Senior Backend Engineer", meta: "Remote · $170k–$210k" },
  { score: 86, tone: "great", title: "Platform Engineer, Go", meta: "Austin, TX · $150k–$185k" },
  { score: 71, tone: "ok", title: "Staff Software Engineer", meta: "New York, NY · $200k+" },
];
const DEMO_KEYWORDS = [
  { k: "Kubernetes", added: true },
  { k: "Go", added: false },
  { k: "gRPC", added: true },
  { k: "PostgreSQL", added: false },
  { k: "Terraform", added: true },
];

/**
 * "Your resume, put to work": the free AI features for signed-in people. Each card only shows when
 * its feature is switched on (NEXT_PUBLIC_AI_MATCH / NEXT_PUBLIC_RESUME_TAILOR), so the home page
 * never promises something the site can't do yet.
 */
function ResumeTools({ signedIn }: { signedIn: boolean }) {
  const match = FLAGS.aiMatch;
  const tailor = FLAGS.resumeTailor;
  if (!match && !tailor) return null;
  return (
    <section className="ai-tools" aria-labelledby="ai-tools-h">
      <div className="ai-tools-head">
        <span className="ai-new">✨ New · free with an account</span>
        <h2 id="ai-tools-h">Your resume, put to work.</h2>
        <p className="c">Upload it once. We&apos;ll show you where you fit best and help you stand out when you apply.</p>
      </div>
      <div className={`ai-cards ${match && tailor ? "two" : "one"}`}>
        {match && (
          <article className="ai-card match-card">
            <div className="ai-art" aria-hidden="true">
              {DEMO_MATCHES.map((m) => (
                <div key={m.title} className="ai-row">
                  <div className={`match ${m.tone}`} style={{ ["--p" as string]: m.score }}><span>{m.score}<small>%</small></span></div>
                  <div><b>{m.title}</b><span>{m.meta}</span></div>
                </div>
              ))}
            </div>
            <h3>See how well you fit every job</h3>
            <p>We read your roles, level and skills, then show a match % on every job, put your best matches first, and tell you why you fit.</p>
            <ul className="ai-points">
              <li>Your top matches in one list</li>
              <li>Your top 10 new matches by email each morning</li>
            </ul>
            <Link href={signedIn ? "/for-you" : "/login?next=%2Ffor-you"} className="btn p">{signedIn ? "See my matches" : "Upload my resume"}</Link>
          </article>
        )}
        {tailor && (
          <article className="ai-card tailor-card">
            <div className="ai-art" aria-hidden="true">
              <div className="ai-doc">
                <div className="ai-doc-top"><span>resume.pdf</span><span className="ai-arrow">→</span><span className="ai-done">tailored</span></div>
                <div className="sk">
                  {DEMO_KEYWORDS.map((w) => (
                    <span key={w.k} className={w.added ? "added" : "have"}>{w.added ? "+ " : "✓ "}{w.k}</span>
                  ))}
                </div>
                <div className="ai-files"><span>PDF</span><span>Word</span><span>Cover note</span></div>
              </div>
            </div>
            <h3>Tailor your resume to any job</h3>
            <p>One click rewrites your resume around the job&apos;s own keywords, so it reads like it was written for that role.</p>
            <ul className="ai-points">
              <li>Keeps your own layout</li>
              <li>Download as PDF or Word, with a short cover note</li>
            </ul>
            <Link href="/search" className="btn p">Find a job to tailor for</Link>
          </article>
        )}
      </div>
    </section>
  );
}

export interface HomeStats {
  openJobs: number;
  newToday: number;
  companies: number;
  source: "db" | "sample";
}

export function HomeView({ stats, latest }: { stats: HomeStats; latest: Job[] }) {
  const router = useRouter();
  const { runQuery, user } = useStore();
  const aiOn = FLAGS.aiMatch || FLAGS.resumeTailor;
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
          Real openings posted by the employers themselves, checked to make sure they&apos;re still live, and easy to search. No recruiters, no reposts, no sign-up to browse.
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
        </div>
      </section>

      <NearYouRow />

      <section className="why">
        {WHY.map((w) => (
          <article key={w.title} className="why-card">
            <div className="why-icon" style={{ background: w.color }} aria-hidden="true">{w.icon}</div>
            <h2>{w.title}</h2>
            <p>{w.body}</p>
          </article>
        ))}
      </section>

      <section>
        <div className="rh">
          <h2 style={{ margin: 0 }}>Just posted</h2>
          <span><Link href="/companies" className="lnk">Companies</Link> <Link href="/search" className="lnk" onClick={() => runQuery("")}>See all jobs →</Link></span>
        </div>
        <JobTicker jobs={latest} />
      </section>

      <ResumeTools signedIn={!!user} />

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

      <section className="cta">
        <h2>Start searching. No account needed.</h2>
        <p>{aiOn
          ? "Make a free account only when you want to save jobs, track applications, or put your resume to work."
          : "Make a free account only when you want to save jobs, track applications or get alerts."}</p>
        <div className="acts center">
          <Link href="/search" className="btn p" onClick={() => runQuery("")}>Browse all jobs</Link>
          <Link href="/companies" className="btn">Browse companies</Link>
          <Link href="/login" className="btn">Create free account</Link>
        </div>
      </section>

    </div>
  );
}
