import { NextResponse, type NextRequest } from "next/server";
import { confirmGuestAlert } from "@/lib/server/guest-alerts";

export const dynamic = "force-dynamic";

/** The "Yes, send me these jobs" button on /alerts/confirm. A form POST, so mail scanners can't trigger it. */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const a = String(form?.get("a") ?? "");
  const t = String(form?.get("t") ?? "");
  const r = await confirmGuestAlert(a, t);
  const q = new URLSearchParams({ a, t, ...(r ? { done: "1" } : {}) });
  return NextResponse.redirect(new URL(`/alerts/confirm?${q}`, req.url), 303);
}
