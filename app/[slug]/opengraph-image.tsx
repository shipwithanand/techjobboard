import { plural } from "@/lib/company-stats";
import { landingTitle, parseLanding } from "@/lib/landing";
import { landingData } from "@/lib/server/landing";
import { OG_SIZE, OG_TYPE, ogImage } from "@/lib/server/og-card";

export const revalidate = 86400;
export const alt = "Job search on TechJobBoard";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export async function generateStaticParams() {
  return [];
}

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
