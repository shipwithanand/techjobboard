import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { LandingAlertButton } from "@/components/LandingAlertButton";
import { JobRow } from "@/components/JobRows";
import { plural } from "@/lib/company-stats";
import { landingFilters, landingPath, landingSearchHref, landingTitle, MIN_JOBS, parseLanding, type Landing } from "@/lib/landing";
import { breadcrumbJsonLd } from "@/lib/server/job-posting";
import { landingData, liveLandings } from "@/lib/server/landing";
import { siteUrl } from "@/lib/server/site";

// Landing pages for common searches ("remote React jobs", "tech jobs in Austin, TX"); see lib/landing.ts.
// Laid out like job sites' search pages: title and key numbers, one-step narrowing chips, then the
// jobs as a scannable list, with companies and nearby searches in a side column.
// Rendered on every visit, like job pages: 1,200+ landing pages, each visited rarely, cost more
// as ISR writes than as renders. Unknown slugs (bots probing /wp-login.php...) store nothing.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) => {
  const l = parseLanding(slug);
  if (!l) return null;
  const [data, live] = await Promise.all([landingData(l), liveLandings()]);
  return { l, data, live };
});

const k = (n: number) => `$${n}k`;
const n = (x: number) => x.toLocaleString("en-US");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: "Page not found · TechJobBoard", robots: { index: false } };
  const { l, data: d } = page;
  const title = landingTitle(l);
  const pay = d.medianPay ? ` Typical posted pay ${k(d.medianPay)}.` : "";
  const description = `${plural(d.total, "open job")} at ${plural(d.companies, "company", "companies")}, straight from their own hiring sites and checked every few hours.${pay} ${d.newThisWeek} new this week. Free, no sign-up.`;
  const url = siteUrl() + landingPath(l);
  return {
    title: `${title}: ${n(d.total)} open now · TechJobBoard`,
    description,
    alternates: { canonical: url },
    // A thin page (a few jobs) stays reachable but out of Google until it fills up.
    robots: d.total >= MIN_JOBS ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { title, description, url, type: "website", siteName: "TechJobBoard" },
    twitter: { card: "summary_large_image", title, description },
  };
}

type Live = Landing & { jobs: number };

/** Up to n live pages that pass the test, biggest first. */
const pick = (live: Live[], test: (x: Live) => boolean, max: number) => live.filter(test).slice(0, max);

type Side = { title: string; items: Live[]; label?: (x: Live) => string };

function SideList({ title, items, label }: Side) {
  if (!items.length) return null;
  return (
    <section className="box lp-side">
      <h2 className="bh">{title}</h2>
      <ul>
        {items.map((x) => (
          <li key={x.slug}>
            <Link href={`/${x.slug}`} prefetch={false}>{label ? label(x) : landingTitle(x)}</Link>
            <span className="c">{n(x.jobs)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function LandingPage({ params }: Props) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();
  const { l, data: d, live } = page;
  const title = landingTitle(l);
  const base = siteUrl();
  // Sideways links keep this page's level: a senior page links to other senior pages.
  const lv = (x: Landing) => x.level?.slug ?? null;
  const others = live.filter((x) => x.slug !== l.slug && lv(x) === lv(l));
  const same = (a: Landing, b: Landing) => a.subject.slug === b.subject.slug;
  const isAll = l.subject.kind === "all";
  // The same search at other levels (and back to all levels), for the level chips.
  const where = (x: Landing) => same(x, l) && x.remote === l.remote && x.city?.slug === l.city?.slug;
  const levels = live.filter((x) => x.slug !== l.slug && where(x) && x.level);
  const anyLevel = l.level ? live.find((x) => where(x) && !x.level) : undefined;

  const crumbs: [string, string][] = [["Software and tech jobs", `${base}/tech-jobs`]];
  if (anyLevel && anyLevel.slug !== "tech-jobs") crumbs.push([landingTitle(anyLevel), base + landingPath(anyLevel)]);
  if (l.slug !== "tech-jobs") crumbs.push([title, base + landingPath(l)]);
  const ld = breadcrumbJsonLd(crumbs);

  // Chips under the title narrow this search one step: remote or a city, or a role within a city.
  const chip = (x: Live, label: string) => ({ href: `/${x.slug}`, label });
  const narrow = l.city
    ? pick(others, (x) => x.city?.slug === l.city!.slug && x.subject.kind === "family", 8).map((x) => chip(x, x.subject.label))
    : l.remote
      ? isAll
        ? pick(others, (x) => x.remote && x.subject.kind === "family", 8).map((x) => chip(x, x.subject.label))
        : []
      : [
          ...pick(others, (x) => same(x, l) && x.remote, 1).map((x) => chip(x, "Remote")),
          ...pick(others, (x) => same(x, l) && !!x.city, 7).map((x) => chip(x, x.city!.name)),
        ];

  // Side column: nearby searches, so people (and Google) can move sideways.
  const side: Side[] = [];
  if (l.city) {
    side.push({ title: `More in ${l.city.label}`, items: pick(others, (x) => x.city?.slug === l.city!.slug && x.subject.kind !== "family" && !same(x, l), 12), label: (x) => x.subject.kind === "all" ? "All software and tech jobs" : x.subject.label });
    side.push({ title: "Other cities", items: pick(others, (x) => same(x, l) && !!x.city, 10), label: (x) => x.city!.label });
    side.push({ title: "Anywhere in the US", items: pick(others, (x) => same(x, l) && !x.city, 2) });
  } else if (isAll && !l.remote) {
    side.push({ title: "By role", items: pick(others, (x) => x.subject.kind === "family" && !x.remote && !x.city, 12), label: (x) => x.subject.label });
    side.push({ title: "By skill", items: pick(others, (x) => x.subject.kind === "skill" && !x.remote && !x.city, 20), label: (x) => x.subject.label });
    side.push({ title: "By city", items: pick(others, (x) => x.subject.kind === "all" && !!x.city, 20), label: (x) => x.city!.label });
    side.push({ title: "Remote", items: pick(others, (x) => x.remote, 12) });
  } else if (l.remote) {
    side.push({ title: "More remote searches", items: pick(others, (x) => x.remote && !(isAll && x.subject.kind === "family"), 16) });
    side.push({ title: "Not only remote", items: pick(others, (x) => same(x, l) && !x.remote && !x.city, 1) });
  } else {
    side.push({ title: l.subject.kind === "family" ? "Other roles" : "Other skills", items: pick(others, (x) => x.subject.kind === l.subject.kind && !x.remote && !x.city, 14), label: (x) => x.subject.label });
    side.push({ title: "More cities", items: pick(others, (x) => same(x, l) && !!x.city, 24).slice(7), label: (x) => x.city!.label });
  }

  const levelChips = [
    ...(anyLevel ? [chip(anyLevel, "All levels")] : []),
    ...levels.map((x) => chip(x, x.level!.short)),
  ];

  return (
    <section className="view landing-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        {l.slug === "tech-jobs" ? (
          <span>Browse</span>
        ) : (
          <>
            <Link href="/tech-jobs">Software and tech jobs</Link> <span aria-hidden="true">/</span>{" "}
            {anyLevel && anyLevel.slug !== "tech-jobs" && (
              <>
                <Link href={`/${anyLevel.slug}`} prefetch={false}>{landingTitle(anyLevel)}</Link> <span aria-hidden="true">/</span>{" "}
              </>
            )}
            <span>{title}</span>
          </>
        )}
      </div>

      <header className="lp-head">
        <div className="lp-top">
        <div className="lp-intro">
        <h1 className="dt">{title}</h1>
        {d.total ? (
          <p className="lp-stats">
            <span><b>{n(d.total)}</b> open jobs</span>
            <span><b>{n(d.companies)}</b> {d.companies === 1 ? "company" : "companies"}</span>
            <span><b>{n(d.newThisWeek)}</b> new this week</span>
            {d.medianPay ? <span>typical pay <b className="pay">{k(d.medianPay)}</b></span> : null}
          </p>
        ) : (
          <p className="c">No open jobs here right now. New ones come in every few hours.</p>
        )}
        <p className="c lp-sub">Straight from companies&apos; own hiring sites, checked several times a day. No reposts, no recruiters.</p>
        </div>
          <div className="lp-acts">
            <Link href={landingSearchHref(l)} className="btn">Filter these jobs</Link>
            <LandingAlertButton name={title} filters={landingFilters(l)} next={landingPath(l)} />
          </div>
        </div>
        {narrow.length > 0 && (
          <div className="lp-chips">
            {narrow.map((x) => <Link key={x.href} href={x.href} prefetch={false} className="chip">{x.label}</Link>)}
          </div>
        )}
        {levelChips.length > 0 && (
          <div className="lp-chips" aria-label="By level">
            {levelChips.map((x) => <Link key={x.href} href={x.href} prefetch={false} className="chip">{x.label}</Link>)}
          </div>
        )}
      </header>

      <div className="lp-grid">
        <div className="lp-main">
          {d.jobs.length > 0 && (
            <>
              <h2 className="lp-h">{d.total > d.jobs.length ? `Newest ${d.jobs.length} jobs` : "All open jobs"}</h2>
              <ul className="rows lp-rows">{d.jobs.map((j) => <JobRow key={j.id} job={j} />)}</ul>
              <div className="acts lp-more">
                {d.total > d.jobs.length && <Link href={landingSearchHref(l)} className="btn">See all {n(d.total)} jobs</Link>}
                <LandingAlertButton name={title} filters={landingFilters(l)} next={landingPath(l)} />
              </div>
            </>
          )}
        </div>
        <aside className="lp-aside">
          {d.top.length > 0 && (
            <section className="box lp-side">
              <h2 className="bh">Hiring the most</h2>
              <ul>
                {d.top.map((c) => (
                  <li key={c.slug}><Link href={`/companies/${c.slug}`} prefetch={false}>{c.name}</Link><span className="c">{c.jobs}</span></li>
                ))}
              </ul>
            </section>
          )}
          {side.map((x) => <SideList key={x.title} {...x} />)}
        </aside>
      </div>
    </section>
  );
}
