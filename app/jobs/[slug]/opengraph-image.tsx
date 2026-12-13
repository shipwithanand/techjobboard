import { payRange } from "@/lib/filters";
import { jobIdFromSlug } from "@/lib/job-url";
import { getJobPage } from "@/lib/server/jobs";
import { OG_SIZE, OG_TYPE, ogImage } from "@/lib/server/og-card";

// Drawn on the first share of a job, then cached for a day (title, company and pay rarely change).
export const revalidate = 86400;
export const alt = "Job details on TechJobBoard";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export async function generateStaticParams() {
  return [];
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = jobIdFromSlug(slug);
  const page = id ? await getJobPage(id) : null;
  if (!page) return ogImage({ title: "Tech jobs straight from the company.", footnote: "Free tech job search · techjobboard.dev" });
  const { job, open } = page;
  return ogImage({
    eyebrow: job.company.name,
    title: job.title,
    chips: [job.pay ? payRange(job.pay) : "", job.setting === "Remote" ? "Remote" : job.location.split(/[;|]/)[0].trim(), open ? "" : "Closed"],
    footnote: open ? "Apply directly with the company · techjobboard.dev" : "This job has closed · see similar jobs on techjobboard.dev",
  });
}
