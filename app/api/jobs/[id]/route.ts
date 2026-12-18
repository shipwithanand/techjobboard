import { NextResponse, type NextRequest } from "next/server";
import { descriptionBlocks } from "@/lib/description";
import { jobIdFromSlug, jobPath } from "@/lib/job-url";
import { getJobPage } from "@/lib/server/jobs";
import { siteUrl } from "@/lib/server/site";

// GET /api/jobs/123  (or /api/jobs/123-senior-engineer-acme, a job page slug)
// One job with its full stored description: the same data its /jobs/[slug] page shows.
// Public job data only, read-only. Closed jobs still answer (open: false) until they are deleted.
//
// Server-side callers only (no CORS header). The cached job's relative times (postedHoursAgo,
// checkedMinutesAgo) go stale, so the answer also carries real timestamps: postedAt, updatedAt,
// checkedAt (when we last saw the job live on the company's site, or when it closed).
//
// Cost: no ISR (long-tail pages must not be ISR). The CDN keeps each answer (404s too) for
// 5 minutes and serves a stale copy for up to an hour while it refreshes, so a caller asking for
// the same job again does not run the function or touch the database.
export const dynamic = "force-dynamic";

const CACHE = "public, s-maxage=300, stale-while-revalidate=3600";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = jobIdFromSlug(raw);
  if (!id) {
    return NextResponse.json({ error: "Job id must be a number." }, { status: 400, headers: { "cache-control": CACHE } });
  }
  try {
    const page = await getJobPage(id);
    if (!page) {
      // Never existed or already deleted (closed jobs go after 14 days). Cache the miss too.
      return NextResponse.json({ error: "Job not found." }, { status: 404, headers: { "cache-control": CACHE } });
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
        checkedAt: page.checkedAt?.toISOString() ?? null,
      },
      { headers: { "cache-control": CACHE } },
    );
  } catch (e) {
    console.error("GET /api/jobs/[id] failed", e);
    return NextResponse.json({ error: "Job is unavailable right now." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
