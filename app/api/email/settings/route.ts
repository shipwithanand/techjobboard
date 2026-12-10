import { NextResponse, type NextRequest } from "next/server";
import { checkEmailToken, setAllAlertFrequency, SETTING_CHOICES } from "@/lib/server/alerts";
import type { AlertFrequency } from "@/lib/types";

export const dynamic = "force-dynamic";

/** The confirm button on /email/settings posts here. */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const userId = String(form.get("u") ?? "");
  const token = String(form.get("t") ?? "");
  const f = String(form.get("f") ?? "") as AlertFrequency;
  if (!checkEmailToken(userId, token) || !(SETTING_CHOICES as readonly string[]).includes(f)) {
    return NextResponse.json({ error: "bad link" }, { status: 400 });
  }
  await setAllAlertFrequency(userId, f);
  const u = new URLSearchParams({ u: userId, t: token, f, done: "1" });
  return NextResponse.redirect(new URL(`/email/settings?${u}`, req.url), 303);
}
