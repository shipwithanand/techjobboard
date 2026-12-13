import type { Metadata } from "next";
import { HomeView, type BrowseGroup } from "@/components/HomeView";
import { landingTitle } from "@/lib/landing";
import { liveLandings } from "@/lib/server/landing";
import { getStats, latestJobs } from "@/lib/server/jobs";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Re-render at most every 5 minutes; the collector runs every 2 hours.
export const revalidate = 300;

export default async function Home() {
  const [stats, latest, live] = await Promise.all([getStats(), latestJobs(16), liveLandings().catch(() => [])]);
  const group = (title: string, test: (l: (typeof live)[number]) => boolean, label?: (l: (typeof live)[number]) => string): BrowseGroup => ({
    title,
    links: live.filter(test).slice(0, 8).map((l) => ({ href: `/${l.slug}`, label: label ? label(l) : landingTitle(l), jobs: l.jobs })),
  });
  const browse = [
    group("By role", (l) => l.subject.kind === "family" && !l.remote && !l.city),
    group("By skill", (l) => l.subject.kind === "skill" && !l.remote && !l.city),
    group("By city", (l) => l.subject.kind === "all" && !!l.city, (l) => l.city!.label),
    group("Remote", (l) => l.remote),
  ];
  return <HomeView stats={stats} latest={latest} browse={browse} />;
}
