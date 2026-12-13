import { OG_SIZE, OG_TYPE, ogImage } from "@/lib/server/og-card";

// The share picture for every page that has none of its own (home, search, companies...).
export const alt = "TechJobBoard: tech jobs straight from the company";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image() {
  return ogImage({
    title: "Tech jobs straight from the company.",
    chips: ["No reposts", "Checked live", "No sign-up"],
    footnote: "Free tech job search · techjobboard.dev",
  });
}
