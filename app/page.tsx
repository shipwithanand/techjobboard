import type { Metadata } from "next";
import { HomeView } from "@/components/HomeView";
import { getStats, latestJobs } from "@/lib/server/jobs";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Re-render at most every 5 minutes; the collector runs every 2 hours.
export const revalidate = 300;

export default async function Home() {
  const [stats, latest] = await Promise.all([getStats(), latestJobs(16)]);
  return <HomeView stats={stats} latest={latest} />;
}
