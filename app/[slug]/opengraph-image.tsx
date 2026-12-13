import { plural } from "@/lib/company-stats";
import { landingTitle, parseLanding } from "@/lib/landing";
import { landingData } from "@/lib/server/landing";
import { OG_SIZE, OG_TYPE, ogImage } from "@/lib/server/og-card";

// Drawn on request and kept in Vercel's CDN cache (see ogImage), not stored as ISR: a share
// image is ~60 KB, so each ISR copy cost ~8 write units.
export const dynamic = "force-dynamic";
export const alt = "Job search on TechJobBoard";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = parseLanding(slug);
  if (!l) return ogImage({ title: "Tech jobs straight from the company.", footnote: "Free tech job search · techjobboard.dev" });
  const d = await landingData(l);
  return ogImage({
    title: landingTitle(l),
    chips: [plural(d.total, "open job"), plural(d.companies, "company", "companies"), d.medianPay ? `~$${d.medianPay}k` : ""],
    footnote: "Straight from companies' own hiring sites · techjobboard.dev",
  });
}
