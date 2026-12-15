import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CompanyAbout, techInJobs } from "@/components/CompanyAbout";
import { CompanyJobs } from "@/components/CompanyJobs";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CompanyTabs } from "@/components/CompanyTabs";
import { LandingAlertButton } from "@/components/LandingAlertButton";
import { plural } from "@/lib/company-stats";
import { FEATURES } from "@/lib/features";
import { emptyFilters, payRange } from "@/lib/filters";
import { getCompanyProfile, similarCompanies } from "@/lib/server/company-profiles";
import { getCompanyPage } from "@/lib/server/company-pages";
import { breadcrumbJsonLd, logoUrlFor } from "@/lib/server/job-posting";
import { siteUrl } from "@/lib/server/site";

// Rendered on every visit, like job pages: ~1,000 rarely visited pages cost more as ISR writes
// than as renders.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) => getCompanyPage(slug));
// The About tab's profile: one small row, read only when the feature is on.
const loadProfile = cache(async (companyId: number) => (FEATURES.companyAbout && companyId ? getCompanyProfile(companyId) : null));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: "Company not found · TechJobBoard", robots: { index: false } };
  const { company: co, stats: s } = page;
  const profile = await loadProfile(page.companyId);
  const pay = s.pay.length ? ` Posted pay ${payRange([Math.min(...s.pay.map((p) => p.low)), Math.max(...s.pay.map((p) => p.high))])}.` : "";
  const title = `${co.name} careers: ${plural(s.open, "open software job")}`;
  const what = profile?.tagline ? `${co.name}: ${profile.tagline.replace(/\.$/, "")}. ` : "";
  const description = `${what}Is ${co.name} hiring? ${co.name} has ${plural(s.open, "open software job")} in the US${s.new30 ? `, ${s.new30} posted in the last 30 days` : ""}.${pay}${s.settings.Remote ? ` ${s.settings.Remote} remote.` : ""} Every job is checked live on ${co.name}'s own hiring site.`;
  const url = `${siteUrl()}/companies/${co.id}`;
  return {
    title: `${title} · TechJobBoard`,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "TechJobBoard" },
    twitter: { card: "summary_large_image", title, description },
  };
}

const med = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
};

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();
  const { company: co, jobs, stats: s, trend } = page;
  const profile = await loadProfile(page.companyId);
  const similar = profile ? await similarCompanies(page.companyId, profile.category) : [];
  const site = co.domain ? `https://${co.domain}` : null;
  const about = profile?.tagline || [co.industry, co.size && `${co.size} people`].filter(Boolean).join(" · ");
  const n = (x: number) => x.toLocaleString("en-US");
  const ld = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: co.name,
    ...(site ? { url: site } : {}),
    ...(co.domain ? { logo: logoUrlFor(siteUrl(), co.domain) } : {}),
    ...(profile
      ? {
          description: profile.about,
          ...(profile.founded ? { foundingDate: String(profile.founded) } : {}),
          ...(profile.hq ? { address: { "@type": "PostalAddress", addressLocality: profile.hq } } : {}),
          ...(profile.wikidata ? { sameAs: [`https://www.wikidata.org/wiki/${profile.wikidata}`] } : {}),
          ...(profile.ticker ? { tickerSymbol: profile.ticker } : {}),
        }
      : {}),
  };
  const crumbs = breadcrumbJsonLd([
    ["Companies", `${siteUrl()}/companies`],
    [co.name, `${siteUrl()}/companies/${co.id}`],
  ]);
  const trendText = trend
    ? trend.change === 0
      ? `same as ${trend.daysAgo} days ago`
      : `${trend.change > 0 ? "up" : "down"} ${Math.abs(trend.change)} in ${trend.daysAgo} days`
    : null;
  const paid = jobs.filter((j) => j.pay);
  const typical: [number, number] | null = paid.length >= 3 ? [med(paid.map((j) => j.pay![0])), med(paid.map((j) => j.pay![1]))] : null;
  // Pay bars share one scale: the lowest low to the highest high, in $25k steps.
  const lo = s.pay.length ? Math.floor(Math.min(...s.pay.map((p) => p.low)) / 25) * 25 : 0;
  const hi = s.pay.length ? Math.ceil(Math.max(...s.pay.map((p) => p.high)) / 25) * 25 : 1;
  const pct = (x: number) => `${(((x - lo) / Math.max(1, hi - lo)) * 100).toFixed(1)}%`;
  const total = s.settings.Remote + s.settings.Hybrid + s.settings.Onsite || 1;
  const unsaid = s.open - s.visaYes - s.visaNo;
  // Rows only need what the list shows; leave the long text out of the page data.
  const rows = jobs.map(({ locations: _l, summary: _s, wants: _w, ...j }) => ({ ...j, summary: [] }));

  const jobsPanel = (
    <div className="lp-grid cp-grid">
      <div className="lp-main">
        <CompanyJobs slug={co.id} name={co.name} jobs={rows} />
      </div>
      <aside className="lp-aside">
        {s.pay.length > 0 && (
          <section className="box lp-side">
            <h2 className="bh">Pay by level</h2>
            <ul className="cp-pay">
              {s.pay.map((p) => (
                <li key={p.level}>
                  <div className="cp-pay-top"><span><b>{p.level}</b> <span className="c">{plural(p.jobs, "job")}</span></span><b className="cp-rng">{payRange([p.low, p.high])}</b></div>
                  <div className="cp-track" aria-hidden="true"><span style={{ left: pct(p.low), width: `calc(${pct(p.high)} - ${pct(p.low)})` }} /></div>
                </li>
              ))}
            </ul>
            <div className="cp-axis" aria-hidden="true"><span>${lo}k</span><span>${hi}k</span></div>
            <p className="hint">Yearly base pay {co.name} posts, middle of the lows and highs. From {plural(s.payListed, "job")} that list pay.</p>
          </section>
        )}
        <section className="box lp-side">
          <h2 className="bh">Where they hire</h2>
          <div className="cp-split" aria-hidden="true">
            {(["Remote", "Hybrid", "Onsite"] as const).map((k) => s.settings[k] > 0 && <span key={k} className={`k-${k}`} style={{ width: `${(s.settings[k] / total) * 100}%` }} />)}
          </div>
          <div className="cp-legend">
            {(["Remote", "Hybrid", "Onsite"] as const).filter((k) => s.settings[k]).map((k) => <span key={k}><i className={`k-${k}`} />{k} {n(s.settings[k])}</span>)}
          </div>
          {s.places.length > 0 && (
            <ul>
              {s.places.map((p) => <li key={p.name}><span>{p.name}</span><span className="c">{n(p.jobs)}</span></li>)}
            </ul>
          )}
        </section>
        <section className="box lp-side">
          <h2 className="bh">Visa sponsorship</h2>
          {s.visaYes + s.visaNo > 0 ? (
            <>
              <div className="cp-visa">
                {s.visaYes > 0 && <span className="tg yes">✓ {plural(s.visaYes, "job sponsors", "jobs sponsor")}</span>}
                {s.visaNo > 0 && <span className="tg no">✕ {n(s.visaNo)} {s.visaNo === 1 ? "says" : "say"} no</span>}
              </div>
              {unsaid > 0 && <p className="hint">The other {n(unsaid)} don&apos;t say. Ask the recruiter.</p>}
            </>
          ) : (
            <p className="hint">None of the open jobs mention sponsorship either way. Ask the recruiter.</p>
          )}
        </section>
      </aside>
    </div>
  );

  return (
    <section className="view company-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        <Link href="/companies">Companies</Link> <span aria-hidden="true">/</span> <span>{co.name}</span>
      </div>

      <header className="cp-head">
        <div className="cp-intro">
          <div className="cp-id">
            <CompanyLogo company={co} big />
            <div>
              <h1 className="dt">{co.name} jobs</h1>
              {(about || site) && (
                <div className="c">
                  {about}
                  {site && (
                    <>
                      {about ? " · " : ""}
                      <a href={site} target="_blank" rel="noopener noreferrer">{co.domain} ↗</a>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          <p className="lp-stats cp-stats">
            <span><b>{n(s.open)}</b> open tech {s.open === 1 ? "job" : "jobs"}</span>
            <span><b>{n(s.new30)}</b> new in 30 days</span>
            {s.settings.Remote > 0 && <span><b>{n(s.settings.Remote)}</b> remote</span>}
            {typical && <span>typical pay <b className="pay">{payRange(typical)}</b></span>}
            {trendText && <span>hiring {trendText}</span>}
          </p>
        </div>
        <div className="lp-acts">
          <LandingAlertButton name={`${co.name} jobs`} filters={{ ...emptyFilters(), companies: [co.id] }} next={`/companies/${co.id}`} label={`Email me new ${co.name} jobs`} />
        </div>
      </header>

      {profile ? (
        <CompanyTabs
          name={co.name}
          jobsCount={s.open}
          jobs={jobsPanel}
          about={<CompanyAbout name={co.name} p={profile} stats={s} tech={techInJobs(jobs)} similar={similar} now={Date.now()} />}
        />
      ) : (
        jobsPanel
      )}
    </section>
  );
}
