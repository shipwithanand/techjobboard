import { plural } from "@/lib/company-stats";
import { payRange } from "@/lib/filters";
import { getCompanyPage } from "@/lib/server/company-pages";
import { OG_SIZE, OG_TYPE, ogImage } from "@/lib/server/og-card";

// Drawn on request and kept in Vercel's CDN cache (see ogImage), not stored as ISR: a share
// image is ~60 KB, so each ISR copy cost ~8 write units.
export const dynamic = "force-dynamic";
export const alt = "Company hiring page on TechJobBoard";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getCompanyPage(slug);
  if (!page) return ogImage({ title: "Tech companies hiring now.", footnote: "Free tech job search · techjobboard.dev" });
  const { company: co, stats: s } = page;
  const pay = s.pay.length ? payRange([Math.min(...s.pay.map((p) => p.low)), Math.max(...s.pay.map((p) => p.high))]) : "";
  return ogImage({
    eyebrow: "Is it hiring?",
    title: `${co.name} software jobs`,
    chips: [plural(s.open, "open job"), pay, s.settings.Remote ? `${s.settings.Remote} remote` : ""],
    footnote: "Pay, locations and every open job · techjobboard.dev",
  });
}
