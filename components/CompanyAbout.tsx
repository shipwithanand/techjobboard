import Link from "next/link";
import type { CompanyStats } from "@/lib/company-stats";
import { THEME_LOOK, shortDate, type CompanyProfile } from "@/lib/company-profile";
import { FeedbackLink } from "./FeedbackLink";

const n = (x: number) => x.toLocaleString("en-US");
const ago = (d: Date, now: number) => {
  const days = Math.floor((now - d.getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};
const monthYear = (d: Date) => d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Skill names too general to be worth listing as "tech". */
const NOT_TECH = new Set(
  ["software development", "architecture", "design", "agile", "scrum", "testing", "data structures", "algorithms", "system design", "multi tier web services", "multi-tier web services", "communication", "leadership"],
);

/** The tech their open jobs ask for most: counted from skills already stored per job (no AI). */
export function techInJobs(jobs: { mustHave: string[]; niceToHave: string[] }[], max = 10): [string, number][] {
  const count = new Map<string, number>();
  for (const j of jobs) for (const k of new Set([...j.mustHave, ...j.niceToHave])) if (!NOT_TECH.has(k.toLowerCase())) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
}

/** The "About X" tab of a company page: what they do, what's happening, perks, tech, similar companies. */
export function CompanyAbout({ name, p, stats: s, tech, similar, now }: {
  name: string;
  p: CompanyProfile;
  stats: CompanyStats;
  tech: [string, number][];
  similar: { slug: string; name: string; open: number }[];
  now: number;
}) {
  const facts: [string, string, string][] = [];
  if (p.founded) facts.push(["📅", "Founded", String(p.founded)]);
  if (p.hq) facts.push(["📍", "Headquarters", p.hq]);
  if (p.size) facts.push(["👥", "People", p.size]);
  if (p.ownership) facts.push(["🏛️", "Company type", p.ticker ? `${p.ownership} · ${p.ticker}` : p.ownership]);
  if (p.customers) facts.push(["🛒", "Customers", p.customers]);
  const top = s.families[0]?.name;
  return (
    <div className="lp-grid cp-grid">
      <div className="lp-main">
        <section className="box cp-about" aria-labelledby="cp-about-h">
          <div>
            <h2 id="cp-about-h" className="cp-about-h">What {name} does</h2>
            <p className="cp-blurb">{p.about}</p>
            {p.knownFor.length > 0 && (
              <div className="cp-known">
                <span className="c">Known for</span>
                {p.knownFor.map((k) => <span key={k} className="tg">{k}</span>)}
              </div>
            )}
          </div>
          {facts.length > 0 && (
            <dl className="cp-facts">
              {facts.map(([i, k, v]) => <div key={k}><span className="cp-fi" aria-hidden="true">{i}</span><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          )}
          <p className="hint cp-from">
            From {p.sources.join(", ")}. Updated {monthYear(p.readAt)}. <FeedbackLink>Something wrong? Tell us</FeedbackLink>
          </p>
        </section>

        <section className="cp-pulse" aria-labelledby="cp-pulse-h">
          <div className="cp-pulse-top">
            <h2 id="cp-pulse-h">What&apos;s happening at {name}</h2>
            {p.newsCheckedAt && <span className="cp-live"><i aria-hidden="true" /> News checked {ago(p.newsCheckedAt, now)}</span>}
          </div>
          <div className="cp-themes">
            <div className="cp-theme t-ink">
              <span className="cp-ti" aria-hidden="true">📈</span>
              <b>Hiring</b>
              <span>{s.new30 > 0 ? `${n(s.new30)} new tech ${s.new30 === 1 ? "job" : "jobs"} in 30 days${top ? `, most in ${top}` : ""}` : `${n(s.open)} open tech ${s.open === 1 ? "job" : "jobs"}, none new in 30 days`}</span>
            </div>
            {p.themes.map((t) => (
              <div key={t.kind + t.line} className={`cp-theme t-${THEME_LOOK[t.kind]?.tone ?? "sky"}`}>
                <span className="cp-ti" aria-hidden="true">{THEME_LOOK[t.kind]?.icon ?? "📰"}</span>
                <b>{t.kind}</b>
                <span>{t.line}</span>
              </div>
            ))}
          </div>
          {p.news.length > 0 && (
            <>
              <h3 className="cp-news-h">In the news</h3>
              <div className="cp-cards">
                {p.news.map((x) => (
                  <a key={x.url} className="cp-ncard" href={x.url} target="_blank" rel="noopener noreferrer nofollow">
                    <span className={`cp-topic k-${x.topic.toLowerCase()}`}>{x.topic}</span>
                    <b>{x.title}</b>
                    <span className="cp-src"><i aria-hidden="true">{x.source[0]?.toUpperCase()}</i>{x.source} · {shortDate(x.date)} ↗</span>
                  </a>
                ))}
              </div>
            </>
          )}
        </section>

        {(p.perks.length > 0 || tech.length > 0) && (
          <div className="cp-two">
            {p.perks.length > 0 && (
              <section className="box lp-side">
                <h2 className="bh">Perks they mention</h2>
                <ul className="cp-perks">{p.perks.map((k) => <li key={k}><span>✓ {k}</span></li>)}</ul>
                <p className="hint">From the benefits section of their job posts. Check the post for details.</p>
              </section>
            )}
            {tech.length > 0 && (
              <section className="box lp-side">
                <h2 className="bh">Tech in their jobs</h2>
                <div className="cp-tech sk">{tech.map(([k, c]) => <span key={k}>{k} <i>{n(c)}</i></span>)}</div>
                <p className="hint">How many open jobs ask for each.</p>
              </section>
            )}
          </div>
        )}
      </div>
      <aside className="lp-aside">
        {similar.length > 0 && (
          <section className="box lp-side">
            <h2 className="bh">Similar companies hiring</h2>
            <ul>{similar.map((c) => <li key={c.slug}><Link href={`/companies/${c.slug}`} prefetch={false}>{c.name}</Link><span className="c">{n(c.open)} jobs</span></li>)}</ul>
          </section>
        )}
      </aside>
    </div>
  );
}
