import type { Metadata } from "next";
import { HomeView } from "@/components/HomeView";
import { getStats, latestJobs } from "@/lib/server/jobs";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Re-render at most every 30 minutes; the collector runs every 3 hours by day. (Every 5 minutes cost
// ~8,600 ISR writes a month on its own.)
export const revalidate = 1800;

export default async function Home() {
  const [stats, latest] = await Promise.all([getStats(), latestJobs(6, true)]);
  return <HomeView stats={stats} latest={latest} />;
}
