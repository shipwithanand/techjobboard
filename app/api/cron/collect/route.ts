import { NextResponse, type NextRequest } from "next/server";
import { hasDb } from "@/lib/server/db";
import { runCollector } from "@/lib/server/collector";

// Vercel's limit for one function call. 300 s is the most the Hobby plan allows.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Runs the collector. Called by the GitHub Actions schedule (every 3 hours by day) and
 * by Vercel Cron (daily backup), both with `Authorization: Bearer $CRON_SECRET`.
 * Optional: ?only=stripe,figma to collect just those companies, &force=1 to
 * ignore the re-check interval.
 * Returns `remaining` > 0 when it ran out of time; call again to continue.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasDb()) return NextResponse.json({ error: "DATABASE_URL is not set" }, { status: 500 });
  const sp = req.nextUrl.searchParams;
  const budgetSeconds = Math.min(Number(process.env.COLLECT_BUDGET_SECONDS ?? 270), maxDuration - 10);
  const summary = await runCollector({
    trigger: req.headers.get("user-agent")?.includes("vercel-cron") ? "vercel-cron" : (sp.get("trigger") ?? "http"),
    budgetMs: budgetSeconds * 1000,
    only: sp.get("only")?.split(",").filter(Boolean),
    force: sp.get("force") === "1",
  });
  return NextResponse.json(summary);
}
