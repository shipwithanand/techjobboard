import type { MetadataRoute } from "next";
import { jobPath } from "@/lib/job-url";
import { sitemapCompanies } from "@/lib/server/company-pages";
import { liveLandings } from "@/lib/server/landing";
import { sitemapJobs } from "@/lib/server/jobs";
import { siteUrl } from "@/lib/server/site";

// Rebuilt at most daily: it lists 20,000+ URLs (several MB), so hourly rebuilds cost a lot of
// ISR writes. New jobs still reach search engines within hours through IndexNow and the
// Indexing API (scripts/ping-search.ts).
export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [jobs, companies, landings] = await Promise.all([sitemapJobs(), sitemapCompanies(), liveLandings()]);
  // One sitemap file holds at most 50,000 addresses. Jobs come newest first, so if the site ever
  // outgrows that, the oldest jobs drop out of the file (they stay reachable through links).
  const room = Math.max(0, 50_000 - 3 - landings.length - companies.length);
  return [
    { url: `${base}/`, changeFrequency: "hourly", priority: 1 },
    { url: `${base}/search`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/companies`, changeFrequency: "daily", priority: 0.8 },
    ...landings.map((l) => ({ url: `${base}/${l.slug}`, changeFrequency: "daily" as const, priority: 0.8 })),
    ...companies.map((c) => ({ url: `${base}/companies/${c.slug}`, lastModified: c.updatedAt, changeFrequency: "daily" as const, priority: 0.8 })),
    ...jobs.slice(0, room).map((j) => ({ url: base + jobPath({ id: j.id, title: j.title, company: { name: j.company } }), lastModified: j.updatedAt, changeFrequency: "daily" as const, priority: 0.7 })),
  ];
}
