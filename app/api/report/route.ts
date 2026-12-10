import { after, NextResponse, type NextRequest } from "next/server";
import { isReportReason, REPORT_NOTE_MAX } from "@/lib/report-reasons";
import { hasDb } from "@/lib/server/db";
import { createReport, reporterId } from "@/lib/server/reports";

// Room for an instant ATS re-check on "closed or expired" reports.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** How long the reporter waits for the re-check before we answer "thanks, checking". */
const WAIT_MS = 8_000;

const MESSAGES = {
  received: "Thanks. We'll look into it.",
  checking: "Thanks. We're checking the company's site now.",
  duplicate: "You already reported this job. Thanks!",
  closed: "Thanks! It's gone from the company's site, so we've marked it closed.",
  still_listed: "Thanks. The company still lists it, so it stays up for now. More reports will hide it.",
  hidden: "Thanks. Several people reported this job, so it's hidden now.",
  rate_limited: "That's a lot of reports. Please try again in a bit.",
  not_found: "We couldn't find that job.",
} as const;

// POST /api/report  { jobId, reason, note? }
export async function POST(req: NextRequest) {
  let body: { jobId?: unknown; reason?: unknown; note?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const jobId = Number(body.jobId);
  if (!Number.isSafeInteger(jobId) || jobId <= 0 || !isReportReason(body.reason)) {
    return NextResponse.json({ error: "Pick a reason." }, { status: 400 });
  }
  const note = typeof body.note === "string" ? body.note.slice(0, REPORT_NOTE_MAX) : null;
  // Sample data (no database): nothing to store.
  if (!hasDb()) return NextResponse.json({ status: "received", message: MESSAGES.received });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  try {
    const out = await createReport({ jobId, reason: body.reason, note, reporter: reporterId(ip) });
    let status: keyof typeof MESSAGES = out.status;
    if (out.recheck) {
      const recheck = out.recheck.catch((e) => console.error("report recheck failed", e));
      // Keep the function alive until the re-check is done, even after we answer.
      after(recheck);
      const r = await Promise.race([recheck, new Promise((res) => setTimeout(() => res("timeout"), WAIT_MS))]);
      status = r === "closed" || r === "still_listed" ? r : r === "timeout" ? "checking" : "received";
    }
    const code = status === "rate_limited" ? 429 : status === "not_found" ? 404 : 200;
    return NextResponse.json({ status, message: MESSAGES[status] }, { status: code, headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("POST /api/report failed", e);
    return NextResponse.json({ error: "Couldn't send the report. Please try again." }, { status: 500 });
  }
}
