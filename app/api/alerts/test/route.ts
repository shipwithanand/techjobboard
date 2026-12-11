import { headers } from "next/headers";
import { currentUser } from "@/lib/server/auth";
import { sendTestAlert } from "@/lib/server/alerts";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

/** Sends the signed-in person their combined alert email now, as a test. */
export async function POST(req: Request) {
  const user = await currentUser(await headers());
  if (!user) return Response.json({ error: "Log in to send a test email." }, { status: 401, headers: noStore });
  // A JSON content type can't be sent cross-site without a CORS preflight, which we never allow.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Expected JSON" }, { status: 415 });
  const r = await sendTestAlert(user.id);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: noStore });
  return Response.json({ ok: true, jobs: r.jobs, alerts: r.alerts, email: user.email }, { headers: noStore });
}
