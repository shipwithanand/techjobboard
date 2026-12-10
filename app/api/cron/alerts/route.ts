import { NextResponse, type NextRequest } from "next/server";
import { hasDb } from "@/lib/server/db";
import { runAlertEmails } from "@/lib/server/alerts";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Sends the alert emails that are due. Called by GitHub Actions after each job collection
 * (every 2 hours) with `Authorization: Bearer $CRON_SECRET`.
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
  const summary = await runAlertEmails({
    budgetMs: (maxDuration - 40) * 1000,
    dryRun: sp.get("dry") === "1" ? true : undefined,
    onlyEmail: sp.get("email") ?? undefined,
  });
  return NextResponse.json(summary);
}
