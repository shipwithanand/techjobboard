import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { JobDetail } from "@/components/JobDetail";
import { checkedAgo, payRange } from "@/lib/filters";
import { jobIdFromSlug, jobPath } from "@/lib/job-url";
import { breadcrumbJsonLd, jobPostingJsonLd } from "@/lib/server/job-posting";
import { getJobPage, relatedJobs } from "@/lib/server/jobs";
import { landingTitle } from "@/lib/landing";
import { jobLandings } from "@/lib/server/landing";
import { siteUrl } from "@/lib/server/site";

// Pages are built on first visit and refreshed at most every 30 minutes, so a job that
// closes drops its Google markup within about 2.5 hours (2 h collector + 30 min).
export const revalidate = 1800;

type Props = { params: Promise<{ slug: string }> };

// No pages at build time: each job page is built on its first visit, then cached (ISR).
export async function generateStaticParams() {
  return [];
}

const load = cache(async (slug: string) => {
  const id = jobIdFromSlug(slug);
  return id ? getJobPage(id) : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) return { title: "Job not found · TechJobBoard", robots: { index: false } };
  const { job, open } = page;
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
    // Closed jobs leave Google's index; their page stays for people with a saved link.
    robots: open ? { index: true, follow: true } : { index: false, follow: true },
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

  const [related, searches] = await Promise.all([relatedJobs(job), jobLandings(job, page.locations).catch(() => [])]);
  const paras = page.description.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const base = siteUrl();
  const ld = open ? jobPostingJsonLd(job, page, base + path) : null;
  const crumbs = breadcrumbJsonLd([
    ["All jobs", `${base}/search`],
    [job.company.name, `${base}/companies/${job.companyId}`],
    [job.title, base + path],
  ]);

  return (
    <section className="view job-page">
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <div className="crumbs">
        <Link href="/search">All jobs</Link> <span aria-hidden="true">/</span> <Link href={`/search?company=${encodeURIComponent(job.companyId)}`}>{job.company.name}</Link>
      </div>

      {!open && (
        <div className="box closed-note" role="status">
          <h3>This job has closed</h3>
          <p className="c">
            It was taken down from {job.company.name}&apos;s hiring site {checkedAgo(job.checkedMinutesAgo)}. {related.length > 0 ? "Here are similar jobs that are still open." : ""}
          </p>
        </div>
      )}

      <div className="job-main">
        <JobDetail job={job} />
      </div>

      {paras.length > 0 && (
        <details className="box full-desc">
          <summary>Full job description</summary>
          {paras.map((p, i) => <p key={i}>{p}</p>)}
        </details>
      )}

      {related.length > 0 && (
        <section className="related">
          <h2>{open ? "More jobs like this" : "Similar open jobs"}</h2>
          <ul>
            {related.map((r) => (
              <li key={r.id}>
                <Link href={jobPath(r)}>
                  <b>{r.title}</b>
                  <span className="c">{r.company.name} · {r.location} · {payRange(r.pay)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {searches.length > 0 && (
        <section className="box">
          <h2 className="bh">Related searches</h2>
          <ul className="co-places">
            {searches.map((x) => (
              <li key={x.slug}><Link href={`/${x.slug}`}>{landingTitle(x)}</Link><b>{x.jobs.toLocaleString("en-US")}</b></li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
