import type { NextRequest } from "next/server";
import { aiUser, noStore } from "@/lib/server/api-guard";
import { readyDb } from "@/lib/server/db";
import { getProfile, topMatches } from "@/lib/server/profiles";

export const dynamic = "force-dynamic";

/**
 * GET /api/matches?limit=50&new=1 -> { jobs, scores } : the signed-in person's best matches over
 * every open job (new=1: only jobs we first saw in the last 24 hours). { profile: false } before onboarding.
 */
export async function GET(req: NextRequest) {
  const user = await aiUser();
  if (user instanceof Response) return user;
  const p = await getProfile(user.id);
  if (!p) return Response.json({ profile: false, jobs: [], scores: {} }, { headers: noStore });
  const sp = req.nextUrl.searchParams;
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit")) || 50));
  const sql = await readyDb();
  const hidden = (await sql<{ company: string }[]>`select company from user_hidden_companies where user_id = ${user.id}`).map((r) => r.company);
  const now = new Date();
  const r = await topMatches(p, { limit, hidden, userId: user.id, firstSeen: sp.get("new") === "1" ? { after: new Date(now.getTime() - 24 * 3_600_000), before: now } : undefined });
  return Response.json({ profile: true, ...r }, { headers: noStore });
}
