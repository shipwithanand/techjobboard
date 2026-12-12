import { checkEmailToken } from "@/lib/server/alerts";
import { changeFromEmailLink } from "@/lib/server/guest-alerts";

export const dynamic = "force-dynamic";

/** Changes from the "Manage alerts" page that alert emails link to: { u, t, id, frequency } or { u, t, id, delete: true }. */
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Expected JSON" }, { status: 415 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const u = typeof b?.u === "string" ? b.u : "";
  if (!b || !checkEmailToken(u, typeof b.t === "string" ? b.t : "")) return Response.json({ error: "This link doesn't work" }, { status: 403 });
  const ok = await changeFromEmailLink(u, { id: b.id, frequency: b.frequency, delete: b.delete });
  return Response.json({ ok }, { status: ok ? 200 : 400 });
}
