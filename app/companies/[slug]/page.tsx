import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CompanyLogo } from "@/components/CompanyLogo";
import { plural } from "@/lib/company-stats";
import { ago, emptyFilters, payRange } from "@/lib/filters";
import { jobPath } from "@/lib/job-url";
import { searchHref } from "@/lib/search-url";
import { getCompanyPage } from "@/lib/server/company-pages";
import { breadcrumbJsonLd } from "@/lib/server/job-posting";
import { siteUrl } from "@/lib/server/site";

// Built on first visit, refreshed at most every 30 minutes (like job pages).
export const revalidate = 1800;

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return [];
}

const load = cache(async (slug: string) => getCompanyPage(slug));
const SHOWN = 200;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: "Company not found · TechJobBoard", robots: { index: false } };
  const { company: co, stats: s } = page;
  const pay = s.pay.length ? ` Posted pay ${payRange([Math.min(...s.pay.map((p) => p.low)), Math.max(...s.pay.map((p) => p.high))])}.` : "";
  const title = `${co.name} careers: ${plural(s.open, "open software job")}`;
  const description = `Is ${co.name} hiring? ${co.name} has ${plural(s.open, "open software job")} in the US${s.new30 ? `, ${s.new30} posted in the last 30 days` : ""}.${pay}${s.settings.Remote ? ` ${s.settings.Remote} remote.` : ""} Every job is checked live on ${co.name}'s own hiring site.`;
  const url = `${siteUrl()}/companies/${co.id}`;
  return {
    title: `${title} · TechJobBoard`,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "TechJobBoard" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();
  const { company: co, jobs, stats: s, trend } = page;
  const site = co.domain ? `https://${co.domain}` : null;
  const about = [co.industry, co.size && `${co.size} people`].filter(Boolean).join(" · ");
  const jobsHref = searchHref({ ...emptyFilters(), companies: [co.id] });
  const ld = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: co.name,
    ...(site ? { url: site } : {}),
  };
  const crumbs = breadcrumbJsonLd([
    ["Companies", `${siteUrl()}/companies`],
    [co.name, `${siteUrl()}/companies/${co.id}`],
  ]);
  const trendText = trend
    ? trend.change === 0
      ? `Same as ${trend.daysAgo} days ago`
      : `${trend.change > 0 ? "Up" : "Down"} ${Math.abs(trend.change)} in ${trend.daysAgo} days`
    : null;

  const cant = s.visaNo ? ` ${plural(s.visaNo, "job says", "jobs say")} it can't.` : "";
  const visaText = s.visaYes
    ? `${plural(s.visaYes, "open job says", "open jobs say")} ${co.name} sponsors visas.${cant}`
    : s.visaNo
      ? `No open job says ${co.name} sponsors.${cant}`
      : "None of the open jobs mention sponsorship either way. Ask the recruiter.";

  return (
    <section className="view job-page company-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        <Link href="/companies">Companies</Link> <span aria-hidden="true">/</span> <span>{co.name}</span>
      </div>

      <div className="sh co-head">
        <CompanyLogo company={co} big />
        <div>
          <h1 className="dt">{co.name} software jobs</h1>
          <div className="c">
            {about}
            {site && (
              <>
                {about ? " · " : ""}
                <a className="lnk" style={{ padding: 0 }} href={site} target="_blank" rel="noopener noreferrer">{co.domain} ↗</a>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="facts co-facts">
        <div><small>Open software jobs</small><b>{s.open.toLocaleString("en-US")}</b></div>
        <div>
          <small>Posted in the last 30 days</small>
          <b>{s.new30.toLocaleString("en-US")}</b>
          <span className="c"> · {s.new7} this week</span>
        </div>
        {trendText && <div><small>Hiring trend</small><b>{trendText}</b></div>}
        <div><small>Remote</small><b>{s.settings.Remote ? plural(s.settings.Remote, "job") : "None right now"}</b></div>
      </div>

      <div className="acts">
        <Link href={jobsHref} className="btn p">See all {s.open} {co.name} jobs</Link>
        {site && <a href={site} target="_blank" rel="noopener noreferrer" className="btn">Company website ↗</a>}
      </div>
      <p className="hint co-alert-hint">Filter by level, pay or remote there, and save it as an alert to get an email when {co.name} posts a new job.</p>

      <section className="box">
        <h2 className="bh">Pay ranges</h2>
        {s.pay.length ? (
          <>
            <table className="co-pay">
              <thead><tr><th>Level</th><th>Typical posted range</th><th>Jobs</th></tr></thead>
              <tbody>
                {s.pay.map((p) => (
                  <tr key={p.level}><td>{p.level}</td><td><span className="pay">{payRange([p.low, p.high])}</span></td><td className="c">{p.jobs}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="hint">Middle of the lows and highs {co.name} posts, yearly base pay. From {plural(s.payListed, "open job")} that list pay.</p>
          </>
        ) : (
          <p className="c">{s.payListed ? `Only ${plural(s.payListed, "job")} lists pay, not enough to show ranges by level.` : `${co.name}'s open jobs don't list pay.`}</p>
        )}
      </section>

      <section className="box">
        <h2 className="bh">Where they hire</h2>
        <div className="sk">
          {(["Remote", "Hybrid", "Onsite"] as const).filter((k) => s.settings[k]).map((k) => <span key={k}>{k} · {s.settings[k]}</span>)}
        </div>
        {s.places.length > 0 && (
          <ul className="co-places">
            {s.places.map((p) => <li key={p.name}><span>{p.name}</span><b>{p.jobs}</b></li>)}
          </ul>
        )}
      </section>

      <section className="box">
        <h2 className="bh">Visa sponsorship</h2>
        <p className="c">
          {visaText}
        </p>
      </section>

      {s.families.length > 1 && (
        <section className="box">
          <h2 className="bh">Kinds of roles</h2>
          <div className="sk">{s.families.map((f) => <span key={f.name}>{f.name} · {f.jobs}</span>)}</div>
        </section>
      )}

      <section className="related co-jobs">
        <h2>All open jobs at {co.name}</h2>
        <ul>
          {jobs.slice(0, SHOWN).map((j) => (
            <li key={j.id}>
              <Link href={jobPath(j)}>
                <b>{j.title}</b>
                <span className="c">{j.location} · {j.level} · {payRange(j.pay)} · posted {ago(j.postedHoursAgo)}</span>
              </Link>
            </li>
          ))}
        </ul>
        {jobs.length > SHOWN && (
          <p className="c">Showing the newest {SHOWN}. <Link className="lnk" style={{ padding: 0 }} href={jobsHref}>See all {jobs.length} in search</Link></p>
        )}
      </section>
    </section>
  );
}
