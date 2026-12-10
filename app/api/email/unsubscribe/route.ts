import { NextResponse, type NextRequest } from "next/server";
import { checkEmailToken, setAllAlertFrequency } from "@/lib/server/alerts";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (RFC 8058). Gmail, Apple Mail and others POST here when the reader taps
 * their own "Unsubscribe" button, which they show because of our List-Unsubscribe header.
 */
export async function POST(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const userId = sp.get("u") ?? "";
  if (!checkEmailToken(userId, sp.get("t") ?? "")) return NextResponse.json({ error: "bad link" }, { status: 400 });
  await setAllAlertFrequency(userId, "Off");
  return NextResponse.json({ ok: true });
}

/** Someone opened the header link in a browser: show the normal confirm page instead of acting on a GET. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const u = new URLSearchParams({ u: sp.get("u") ?? "", t: sp.get("t") ?? "", f: "Off" });
  return NextResponse.redirect(new URL(`/email/settings?${u}`, req.url), 303);
}
