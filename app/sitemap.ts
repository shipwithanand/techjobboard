import type { MetadataRoute } from "next";
import { jobPath } from "@/lib/job-url";
import { sitemapJobs } from "@/lib/server/jobs";
import { siteUrl } from "@/lib/server/site";

// Rebuilt at most hourly; the collector adds and closes jobs every 2 hours.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const jobs = await sitemapJobs();
  return [
    { url: `${base}/`, changeFrequency: "hourly", priority: 1 },
    { url: `${base}/search`, changeFrequency: "hourly", priority: 0.9 },
    ...jobs.map((j) => ({ url: base + jobPath({ id: j.id, title: j.title, company: { name: j.company } }), lastModified: j.updatedAt, changeFrequency: "daily" as const, priority: 0.7 })),
  ];
}
