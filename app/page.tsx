import type { Metadata } from "next";
import { HomeView } from "@/components/HomeView";
import { getStats, latestJobs } from "@/lib/server/jobs";
import { listCompanies } from "@/lib/server/company-pages";
import { MOCK_QUOTES, MOCK_STATS, MOCK_TOP } from "@/components/mock-quotes";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Re-render at most every 30 minutes; the collector runs every 3 hours by day. (Every 5 minutes cost
// ~8,600 ISR writes a month on its own.)
export const revalidate = 1800;

export default async function Home() {
  const [stats, latest, companies] = await Promise.all([getStats(), latestJobs(6, true), listCompanies()]);
  const top = companies.slice(0, 8).map(({ slug, name, color, domain, open }) => ({ slug, name, color, domain, open }));
  void top; // MOCKUP: placeholder numbers/companies/quotes below
  return <HomeView stats={{ ...stats, ...MOCK_STATS }} latest={latest} top={MOCK_TOP} quotes={MOCK_QUOTES} />;
}
