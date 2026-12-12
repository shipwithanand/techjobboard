import { headers } from "next/headers";
import { hasDb } from "@/lib/server/db";
import { createGuestAlert, deleteGuestAlert, guestAlertStatus, updateGuestAlert } from "@/lib/server/guest-alerts";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });

/**
 * Job alerts without an account. One JSON POST, by op:
 *   { op: "create", email, name, filters, frequency }   save it (and send a confirm email if ALERT_CONFIRM_EMAIL=1)
 *   { op: "status", alerts: [{ id, key }] }              this browser's alerts as they are now
 *   { op: "update", id, key, frequency }
 *   { op: "delete", id, key }
 */
export async function POST(req: Request) {
  // A JSON content type can't be sent cross-site without a CORS preflight, which we never allow.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Expected JSON" }, 415);
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return json({ error: "Too large" }, 413);
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Bad JSON" }, 400);
  }
  if (!hasDb()) return json({ error: "Alerts aren't set up yet. Try again later." }, 503);

  switch (b.op) {
    case "create": {
      // Honeypot: a hidden field people never see. Bots fill it in.
      if (typeof b.website === "string" && b.website.trim()) return json({ error: "Try again" }, 400);
      const h = await headers();
      const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
      const r = await createGuestAlert({ email: b.email, name: b.name, filters: b.filters, frequency: b.frequency }, ip);
      return r.ok ? json({ alert: r.alert, emailed: r.emailed, created: r.created }) : json({ error: r.error }, r.status);
    }
    case "status":
      return json({ alerts: await guestAlertStatus(b.alerts) });
    case "update":
      return (await updateGuestAlert(String(b.id ?? ""), b.key, b.frequency)) ? json({ ok: true }) : json({ error: "Bad request" }, 400);
    case "delete":
      return (await deleteGuestAlert(String(b.id ?? ""), b.key)) ? json({ ok: true }) : json({ error: "Bad request" }, 400);
    default:
      return json({ error: "Unknown op" }, 400);
  }
}
