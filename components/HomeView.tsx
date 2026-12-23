"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { emptyFilters } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import { FEATURES as FLAGS } from "@/lib/features";
import { CHECKED_OFTEN } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";
import { NearYouRow } from "./NearMe";
import { FirstJobs } from "./FirstJobs";
import { ProofBand, type ProofCompany, type Quote } from "./ProofBand";


const FEATURES = [
  { title: "Search like you talk", body: "Type “senior go backend remote 150k” and we turn it into filters you can tweak." },
  { title: "Track every application", body: "Saved, Applied, Interviewing, Offer, Ghosted. We nudge you after 21 days of silence." },
  { title: "Alerts in your inbox", body: `We check for new jobs ${CHECKED_OFTEN} and email you the ones that match.` },
];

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
              <li>Your top 10 new matches by email</li>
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
  lastRunAt?: string | null;
  source: "db" | "sample";
}

export function HomeView({ stats, latest, top = [], quotes = [] }: { stats: HomeStats; latest: Job[]; top?: ProofCompany[]; quotes?: Quote[] }) {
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
      <section className="hero hero-fast">
        <p className="eyebrow">Free for job seekers. Always.</p>
        <h1 className="hero-title">
          Tech jobs straight from <mark>the company.</mark>
        </h1>
        <p className="hero-sub">Posted by the employers themselves and checked to be still open. No recruiters, no sign-up.</p>

        <form className="pillbar hero-pill" role="search" onSubmit={submit}>
          <div className="pf grow">
            <label htmlFor="hq">Role, skill or company</label>
            <input id="hq" placeholder="e.g. senior go backend remote" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <button className="go" type="submit">Find jobs</button>
        </form>
      </section>

      <FirstJobs latest={latest} />

      <ProofBand newToday={stats.newToday} companies={stats.companies} lastRunAt={stats.lastRunAt ?? null} top={top} quotes={quotes} />

      <NearYouRow />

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
