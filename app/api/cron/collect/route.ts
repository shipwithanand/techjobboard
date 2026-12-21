import { NextResponse, type NextRequest } from "next/server";
import { hasDb } from "@/lib/server/db";
import { runCollector } from "@/lib/server/collector";

// Vercel's limit for one function call. 300 s is the most the Hobby plan allows.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Runs the collector on Vercel. Only used when the Collect jobs workflow has no DATABASE_URL
 * secret (it normally collects inside GitHub Actions), with `Authorization: Bearer $CRON_SECRET`.
 * The daily Vercel Cron backup was removed Dec 16 to save function CPU.
 * Optional: ?only=stripe,figma to collect just those companies, ?ats=workday for one hiring
 * system only, &budget=200 for a shorter time budget in seconds, &force=1 to ignore the
 * re-check interval.
 * Returns `remaining` > 0 when it ran out of time; call again to continue.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasDb()) return NextResponse.json({ error: "DATABASE_URL is not set" }, { status: 500 });
  const sp = req.nextUrl.searchParams;
  // Keep room after the budget: a company already started (a big Workday site reads for a minute
  // or more) must finish before Vercel stops the call, or the run is left half-recorded.
  const asked = Number(sp.get("budget")) || Number(process.env.COLLECT_BUDGET_SECONDS ?? 200);
  const budgetSeconds = Math.max(30, Math.min(asked, maxDuration - 10));
  const ats = sp.get("ats")?.trim().toLowerCase() || undefined;
  const summary = await runCollector({
    trigger: req.headers.get("user-agent")?.includes("vercel-cron") ? "vercel-cron" : (sp.get("trigger") ?? "http"),
    budgetMs: budgetSeconds * 1000,
    only: sp.get("only")?.split(",").filter(Boolean),
    ats: ats && /^[a-z]+$/.test(ats) ? ats : undefined,
    force: sp.get("force") === "1",
  });
  return NextResponse.json(summary);
}
