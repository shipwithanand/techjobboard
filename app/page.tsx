import type { Metadata } from "next";
import { HomeView } from "@/components/HomeView";
import { getStats, latestJobs } from "@/lib/server/jobs";
import { topCompanies } from "@/lib/server/company-pages";
import { QUOTES } from "@/lib/quotes";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Re-render at most every 30 minutes; the collector runs every 3 hours by day. (Every 5 minutes cost
// ~8,600 ISR writes a month on its own.)
export const revalidate = 1800;

export default async function Home() {
  const [stats, latest, top] = await Promise.all([getStats(), latestJobs(6, true), topCompanies(8)]);
  return <HomeView stats={stats} latest={latest} top={top} quotes={QUOTES} />;
}
