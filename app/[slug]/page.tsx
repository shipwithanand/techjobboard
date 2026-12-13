import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { plural } from "@/lib/company-stats";
import { ago, payRange } from "@/lib/filters";
import { jobPath } from "@/lib/job-url";
import { landingPath, landingSearchHref, landingTitle, MIN_JOBS, parseLanding, type Landing } from "@/lib/landing";
import { breadcrumbJsonLd } from "@/lib/server/job-posting";
import { landingData, liveLandings } from "@/lib/server/landing";
import { siteUrl } from "@/lib/server/site";

// Landing pages for common searches ("remote React jobs", "tech jobs in Austin, TX"); see lib/landing.ts.
// Built on first visit, refreshed at most hourly (the collector runs every 2 hours).
export const revalidate = 3600;

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return [];
}

const load = cache(async (slug: string) => {
  const l = parseLanding(slug);
  if (!l) return null;
  const [data, live] = await Promise.all([landingData(l), liveLandings()]);
  return { l, data, live };
});

const k = (n: number) => `$${n}k`;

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
    title: `${title}: ${d.total.toLocaleString("en-US")} open now · TechJobBoard`,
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
const pick = (live: Live[], test: (x: Live) => boolean, n: number) => live.filter(test).slice(0, n);

function LinkList({ title, items, label }: { title: string; items: Live[]; label?: (x: Live) => string }) {
  if (!items.length) return null;
  return (
    <section className="box">
      <h2 className="bh">{title}</h2>
      <ul className="co-places">
        {items.map((x) => (
          <li key={x.slug}>
            <Link href={`/${x.slug}`}>{label ? label(x) : landingTitle(x)}</Link>
            <b>{x.jobs.toLocaleString("en-US")}</b>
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
  const others = live.filter((x) => x.slug !== l.slug);
  const same = (a: Landing, b: Landing) => a.subject.slug === b.subject.slug;

  const crumbs: [string, string][] = [["Tech jobs", `${base}/tech-jobs`]];
  if (l.slug !== "tech-jobs") crumbs.push([title, base + landingPath(l)]);
  const ld = breadcrumbJsonLd(crumbs);

  // Links that help people (and Google) move sideways to nearby searches.
  const isAll = l.subject.kind === "all";
  const lists: { title: string; items: Live[]; label?: (x: Live) => string }[] = [];
  if (l.city) {
    lists.push({ title: `More searches in ${l.city.label}`, items: pick(others, (x) => x.city?.slug === l.city!.slug && !same(x, l), 18) });
    lists.push({ title: `${landingTitle({ ...l, city: null })} in other cities`, items: pick(others, (x) => same(x, l) && !!x.city, 12), label: (x) => x.city!.label });
    lists.push({ title: "Also look at", items: pick(others, (x) => same(x, l) && !x.city, 2) });
  } else if (isAll && !l.remote) {
    lists.push({ title: "Jobs by role", items: pick(others, (x) => x.subject.kind === "family" && !x.remote && !x.city, 20) });
    lists.push({ title: "Jobs by skill", items: pick(others, (x) => x.subject.kind === "skill" && !x.remote && !x.city, 40) });
    lists.push({ title: "Jobs by city", items: pick(others, (x) => x.subject.kind === "all" && !!x.city, 40), label: (x) => x.city!.label });
    lists.push({ title: "Remote jobs", items: pick(others, (x) => x.remote, 30) });
  } else if (l.remote) {
    lists.push({ title: "More remote searches", items: pick(others, (x) => x.remote, 30) });
    lists.push({ title: "Also look at", items: pick(others, (x) => same(x, l) && !x.remote && !x.city, 1) });
  } else {
    lists.push({ title: `${title} by city`, items: pick(others, (x) => same(x, l) && !!x.city, 24), label: (x) => x.city!.label });
    lists.push({ title: "Remote", items: pick(others, (x) => same(x, l) && x.remote, 1) });
    lists.push({ title: l.subject.kind === "family" ? "Other roles" : "Other skills", items: pick(others, (x) => x.subject.kind === l.subject.kind && !x.remote && !x.city, 24) });
  }

  const facts = [
    { k: "Open jobs", v: d.total.toLocaleString("en-US"), extra: `at ${plural(d.companies, "company", "companies")}` },
    { k: "Posted in the last 7 days", v: d.newThisWeek.toLocaleString("en-US") },
    { k: "Typical posted pay", v: d.medianPay ? k(d.medianPay) : "Not enough data", extra: d.medianPay ? `from ${plural(d.paid, "job")} that list pay` : "" },
    ...(l.remote ? [] : [{ k: "Remote", v: d.remote ? plural(d.remote, "job") : "None right now" }]),
  ];

  return (
    <section className="view job-page landing-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        {l.slug === "tech-jobs" ? <span>Browse</span> : <><Link href="/tech-jobs">Tech jobs</Link> <span aria-hidden="true">/</span> <span>{title}</span></>}
      </div>
      <h1 className="dt">{title}</h1>
      <p className="c landing-lede">
        {d.total
          ? `${plural(d.total, "open job")} at ${plural(d.companies, "company", "companies")}, straight from their own hiring sites. We check every job every few hours, so closed ones drop off fast.`
          : "No open jobs here right now. New ones come in every few hours."}
      </p>

      <div className="facts co-facts">
        {facts.map((f) => (
          <div key={f.k}>
            <small>{f.k}</small>
            <b>{f.v}</b>
            {f.extra && <span className="c"> · {f.extra}</span>}
          </div>
        ))}
      </div>

      <div className="acts">
        <Link href={landingSearchHref(l)} className="btn p">Filter these jobs</Link>
        <Link href="/companies" className="btn">Browse companies</Link>
      </div>
      <p className="hint">Narrow by level, pay or visa sponsorship in search, and save it as an alert to get new matches by email.</p>

      {d.top.length > 0 && (
        <section className="box">
          <h2 className="bh">Hiring the most</h2>
          <ul className="co-places">
            {d.top.map((c) => (
              <li key={c.slug}><Link href={`/companies/${c.slug}`}>{c.name}</Link><b>{c.jobs}</b></li>
            ))}
          </ul>
        </section>
      )}

      {d.jobs.length > 0 && (
        <section className="related">
          <h2>{d.total > d.jobs.length ? `Newest ${d.jobs.length} of ${d.total.toLocaleString("en-US")}` : "All open jobs"}</h2>
          <ul>
            {d.jobs.map((j) => (
              <li key={j.id}>
                <Link href={jobPath(j)}>
                  <b>{j.title}</b>
                  <span className="c">{j.company.name} · {j.setting === "Remote" ? "Remote" : j.location} · {payRange(j.pay)} · {ago(j.postedHoursAgo)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {d.total > d.jobs.length && (
            <div className="acts"><Link href={landingSearchHref(l)} className="btn p">See all {d.total.toLocaleString("en-US")} jobs</Link></div>
          )}
        </section>
      )}

      {lists.map((x) => <LinkList key={x.title} {...x} />)}
    </section>
  );
}
