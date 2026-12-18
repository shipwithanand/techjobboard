import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { JobDetail } from "@/components/JobDetail";
import { CompanyLogo } from "@/components/CompanyLogo";
import { JobRow } from "@/components/JobRows";
import { ReadMore } from "@/components/ReadMore";
import { descriptionBlocks } from "@/lib/description";
import { checkedAgo, payRange } from "@/lib/filters";
import { jobIdFromSlug, jobPath } from "@/lib/job-url";
import { breadcrumbJsonLd, jobPostingJsonLd, logoUrlFor } from "@/lib/server/job-posting";
import { getJobPage, relatedJobs } from "@/lib/server/jobs";
import { landingTitle } from "@/lib/landing";
import { jobLandings } from "@/lib/server/landing";
import { companyGlance } from "@/lib/server/company-pages";
import { siteUrl } from "@/lib/server/site";

// Rendered on every visit, not cached as ISR. There are 20,000+ job pages and each is visited
// rarely (mostly by search engine crawlers), so ISR rebuilt and re-stored a page on nearly every
// visit, which used up Vercel's free ISR write allowance. Rendering costs about the same CPU,
// writes nothing, and a closed job shows as closed at once.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) => {
  const id = jobIdFromSlug(slug);
  return id ? getJobPage(id) : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: "Job not found · TechJobBoard", robots: { index: false } };
  const { job, open, listed } = page;
  const co = job.company.name;
  const title = `${job.title} at ${co}`;
  const description = open
    ? `${co} is hiring a ${job.title} (${job.location}). ${job.pay ? `Pay ${payRange(job.pay)}. ` : ""}Verified live on ${co}'s hiring site. Apply directly with the company.`
    : `This ${job.title} job at ${co} has closed. See similar open tech jobs on TechJobBoard.`;
  const url = siteUrl() + jobPath(job);
  return {
    title: `${title} · TechJobBoard`,
    description,
    alternates: { canonical: url },
    // Closed jobs leave Google's index; their page stays for people with a saved link. Duplicates and
    // jobs hidden as non-tech stay out too (one listing per job in Google).
    robots: listed ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { title, description, url, type: "website", siteName: "TechJobBoard" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function JobPage({ params }: Props) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();
  const { job, open } = page;
  const path = jobPath(job);
  // Old or hand-typed words after the id: send people (and Google) to the current address.
  if (`/jobs/${slug}` !== path) permanentRedirect(path);

  const [related, searches, glance] = await Promise.all([
    relatedJobs(job),
    jobLandings(job, page.locations).catch(() => []),
    companyGlance(job.companyId).catch(() => null),
  ]);
  // Lines we saved as list items come back as bullets; the rest are headings and paragraphs.
  const blocks = descriptionBlocks(page.description, [...page.responsibilities, ...page.requirements]);
  const base = siteUrl();
  const ld = page.listed ? jobPostingJsonLd(job, { ...page, logoUrl: logoUrlFor(base, page.domain) }, base + path) : null;
  const crumbs = breadcrumbJsonLd([
    ["Software and tech jobs", `${base}/tech-jobs`],
    [job.company.name, `${base}/companies/${job.companyId}`],
    [job.title, base + path],
  ]);
  const co = job.company;
  const n = (x: number) => x.toLocaleString("en-US");
  const about = [co.industry, co.size && `${co.size} people`].filter(Boolean).join(" · ");

  const description = blocks.length > 0 && (
    <section>
      <h2>Full job description <span className="c">from {co.name}&apos;s posting</span></h2>
      <ReadMore>
        {blocks.map((b, i) =>
          b.kind === "h" ? <h3 key={i}>{b.text}</h3> : b.kind === "ul" ? <ul key={i}>{b.items.map((x, k) => <li key={k}>{x}</li>)}</ul> : <p key={i}>{b.text}</p>,
        )}
      </ReadMore>
    </section>
  );

  const aside = (
    <>
      {glance && (
        <section className="box jd-co-card">
          <div className="jd-co-top">
            <CompanyLogo company={co} />
            <div>
              <b>{co.name}</b>
              {about && <span className="c">{about}</span>}
            </div>
          </div>
          <ul className="jd-kv">
            <li><span>Open tech jobs</span><b>{n(glance.open)}</b></li>
            <li><span>New in 30 days</span><b>{n(glance.new30)}</b></li>
            <li><span>Remote jobs</span><b>{glance.remote ? n(glance.remote) : "None"}</b></li>
            <li><span>Visa sponsorship</span><b>{glance.visaYes ? `${n(glance.visaYes)} ${glance.visaYes === 1 ? "job says" : "jobs say"} yes` : "Not mentioned"}</b></li>
          </ul>
          <div className="jd-co-links">
            <Link href={`/search?company=${encodeURIComponent(job.companyId)}`}>See all {n(glance.open)} {co.name} jobs →</Link>
            <Link href={`/companies/${job.companyId}`}>Pay, places and visas →</Link>
          </div>
        </section>
      )}
      {searches.length > 0 && (
        <section className="box lp-side">
          <h2 className="bh">Related searches</h2>
          <ul>
            {searches.map((x) => (
              <li key={x.slug}><Link href={`/${x.slug}`} prefetch={false}>{landingTitle(x)}</Link><span className="c">{n(x.jobs)}</span></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );

  const below = related.length > 0 && (
    <section className="jd-related">
      <h2 className="lp-h">{open ? "More jobs like this" : "Similar open jobs"}</h2>
      <ul className="rows lp-rows">{related.map((r) => <JobRow key={r.id} job={r} />)}</ul>
    </section>
  );

  return (
    <section className="view job-page">
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        <Link href="/tech-jobs">Software and tech jobs</Link> <span aria-hidden="true">/</span> <Link href={`/search?company=${encodeURIComponent(job.companyId)}`}>{co.name}</Link>
      </div>

      {!open && (
        <div className="box closed-note" role="status">
          <h3>This job has closed</h3>
          <p className="c">
            It was taken down from {co.name}&apos;s hiring site {checkedAgo(job.checkedMinutesAgo)}. {related.length > 0 ? "Similar jobs that are still open are below." : ""}
          </p>
        </div>
      )}

      <JobDetail job={job} page={{ description, aside, below }} />
    </section>
  );
}
