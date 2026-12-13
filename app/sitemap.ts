import type { MetadataRoute } from "next";
import { jobPath } from "@/lib/job-url";
import { sitemapCompanies } from "@/lib/server/company-pages";
import { liveLandings } from "@/lib/server/landing";
import { sitemapJobs } from "@/lib/server/jobs";
import { siteUrl } from "@/lib/server/site";

// Rebuilt at most hourly; the collector adds and closes jobs every 2 hours.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [jobs, companies, landings] = await Promise.all([sitemapJobs(), sitemapCompanies(), liveLandings()]);
  return [
    { url: `${base}/`, changeFrequency: "hourly", priority: 1 },
    { url: `${base}/search`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/companies`, changeFrequency: "daily", priority: 0.8 },
    ...landings.map((l) => ({ url: `${base}/${l.slug}`, changeFrequency: "daily" as const, priority: 0.8 })),
    ...companies.map((c) => ({ url: `${base}/companies/${c.slug}`, lastModified: c.updatedAt, changeFrequency: "daily" as const, priority: 0.8 })),
    ...jobs.map((j) => ({ url: base + jobPath({ id: j.id, title: j.title, company: { name: j.company } }), lastModified: j.updatedAt, changeFrequency: "daily" as const, priority: 0.7 })),
  ];
}
