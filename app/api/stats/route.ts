import { NextResponse } from "next/server";
import { getStats } from "@/lib/server/jobs";

export async function GET() {
  return NextResponse.json(await getStats(), { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=900" } });
}
