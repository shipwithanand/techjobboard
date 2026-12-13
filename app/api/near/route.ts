import { NextResponse, type NextRequest } from "next/server";
import { nearJobs } from "@/lib/server/near";
import { isStateCode } from "@/lib/us-states";

// GET /api/near            -> { state: "TX" } the visitor's US state from their IP (Vercel's geo headers), or "".
//                             Never cached: it differs per visitor. No database work.
// GET /api/near?state=TX   -> newest jobs, top cities and per-state counts. The same for everyone, so CDN-cached.
export async function GET(req: NextRequest) {
  const asked = (req.nextUrl.searchParams.get("state") ?? "").toUpperCase();
  if (!asked) {
    const country = req.headers.get("x-vercel-ip-country");
    const region = (req.headers.get("x-vercel-ip-country-region") ?? "").toUpperCase();
    // Local dev has no geo headers; NEAR_DEV_STATE=TX stands in for one.
    const dev = process.env.NODE_ENV !== "production" ? (process.env.NEAR_DEV_STATE ?? "") : "";
    const state = country === "US" && isStateCode(region) ? region : isStateCode(dev) ? dev : "";
    return NextResponse.json({ state }, { headers: { "cache-control": "private, no-store" } });
  }
  if (!isStateCode(asked)) return NextResponse.json({ error: "Unknown state." }, { status: 400 });
  try {
    return NextResponse.json(await nearJobs(asked), { headers: { "cache-control": "public, s-maxage=600, stale-while-revalidate=1800" } });
  } catch (e) {
    console.error("GET /api/near failed", e);
    return NextResponse.json({ error: "Unavailable right now." }, { status: 500 });
  }
}
