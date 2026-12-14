import { NextResponse, type NextRequest } from "next/server";
import { hasDb } from "@/lib/server/db";
import { runAlertEmails } from "@/lib/server/alerts";
import { runMatchEmails } from "@/lib/server/match-emails";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Sends the alert emails that are due. Called by GitHub Actions after each job collection
 * (after each collection) with `Authorization: Bearer $CRON_SECRET`.
 * ?dry=1 builds the emails and logs subjects without sending; &email=you@x.com limits it to one person.
 * Returns `deferred` > 0 when it ran out of time or hit the email limit.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasDb()) return NextResponse.json({ error: "DATABASE_URL is not set" }, { status: 500 });
  const sp = req.nextUrl.searchParams;
  const t0 = Date.now();
  const opts = { dryRun: sp.get("dry") === "1" ? true : undefined, onlyEmail: sp.get("email") ?? undefined };
  const summary = await runAlertEmails({ ...opts, budgetMs: (maxDuration - 100) * 1000 });
  // Daily top matches (AI matching, off unless NEXT_PUBLIC_AI_MATCH=1) go after alerts, with the time and email quota left.
  const matches = await runMatchEmails({ ...opts, budgetMs: Math.max(10_000, (maxDuration - 40) * 1000 - (Date.now() - t0)) });
  return NextResponse.json({ ...summary, matches });
}
