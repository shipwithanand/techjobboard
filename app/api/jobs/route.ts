import { NextResponse, type NextRequest } from "next/server";
import { fromSearchParams } from "@/lib/search-params";
import { getJobsByIds, searchJobs } from "@/lib/server/jobs";

// GET /api/jobs?q=&family=Backend,Data&level=Senior&setting=Remote&stage=&include=Go&exclude=Java
//              &minPay=150&within=168&visa=open|yes&type=internship,contract&noClearance=1
//              &exp=0-1,2-4,5-7,8%2B&expStated=1
//              &hidden=acme&sort=new|pay&limit=30&offset=0
// GET /api/jobs?ids=1,2,3   -> those jobs, open or closed (tracker)
export async function GET(req: NextRequest) {
  const p = fromSearchParams(req.nextUrl.searchParams);
  try {
    if (req.nextUrl.searchParams.has("ids")) {
      return NextResponse.json({ jobs: await getJobsByIds(p.ids) }, { headers: { "cache-control": "no-store" } });
    }
    const res = await searchJobs(p);
    // Results only change when the collector runs; a short CDN cache is plenty.
    return NextResponse.json(res, { headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=600" } });
  } catch (e) {
    console.error("GET /api/jobs failed", e);
    return NextResponse.json({ error: "Search is unavailable right now." }, { status: 500 });
  }
}
