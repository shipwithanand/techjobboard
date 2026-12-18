import { NextResponse, type NextRequest } from "next/server";
import { descriptionBlocks } from "@/lib/description";
import { jobIdFromSlug, jobPath } from "@/lib/job-url";
import { getJobPage } from "@/lib/server/jobs";
import { siteUrl } from "@/lib/server/site";

// GET /api/jobs/123  (or /api/jobs/123-senior-engineer-acme, a job page slug)
// One job with its full stored description: the same data its /jobs/[slug] page shows.
// Public job data only, read-only. Closed jobs still answer (open: false) until they are deleted.
//
// Cost: no ISR (long-tail pages must not be ISR, see vercel-limits). The CDN keeps each answer
// for 30 minutes and serves a stale copy for a day while it refreshes, so a caller asking for the
// same job again does not run the function or touch the database.
// Never ISR: rendered per request, cached only by the CDN headers below.
export const dynamic = "force-dynamic";

const CACHE = "public, s-maxage=1800, stale-while-revalidate=86400";
const CORS = { "access-control-allow-origin": "*" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = jobIdFromSlug(raw);
  if (!id) {
    return NextResponse.json({ error: "Job id must be a number." }, { status: 400, headers: { ...CORS, "cache-control": CACHE } });
  }
  try {
    const page = await getJobPage(id);
    if (!page) {
      // Never existed or already deleted (closed jobs go after 14 days). Cache the miss too.
      return NextResponse.json({ error: "Job not found." }, { status: 404, headers: { ...CORS, "cache-control": CACHE } });
    }
    const { job } = page;
    return NextResponse.json(
      {
        job,
        open: page.open,
        url: siteUrl() + jobPath(job),
        description: page.description,
        descriptionBlocks: descriptionBlocks(page.description, [...page.responsibilities, ...page.requirements]),
        responsibilities: page.responsibilities,
        requirements: page.requirements,
        locations: page.locations,
        postedAt: page.postedAt.toISOString(),
        updatedAt: page.updatedAt.toISOString(),
      },
      { headers: { ...CORS, "cache-control": CACHE } },
    );
  } catch (e) {
    console.error("GET /api/jobs/[id] failed", e);
    return NextResponse.json({ error: "Job is unavailable right now." }, { status: 500, headers: { ...CORS, "cache-control": "no-store" } });
  }
}
