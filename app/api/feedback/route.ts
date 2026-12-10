import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { looksLikeSpam, parseFeedback } from "@/lib/feedback";
import { currentUser } from "@/lib/server/auth";
import { hasDb, readyDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** Notes allowed from one address per hour. */
const PER_HOUR = 5;

/** Saves a note from the site's Feedback button. */
export async function POST(req: Request) {
  // A JSON content type can't be sent cross-site without a CORS preflight, which we never allow.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Expected JSON" }, { status: 415 });
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return Response.json({ error: "Too long" }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  // Honeypot: a hidden field people never see. Bots fill it in; pretend it worked.
  if (typeof body.website === "string" && body.website.trim()) return Response.json({ ok: true });

  const parsed = parseFeedback(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { kind, message, email, page } = parsed.value;
  if (looksLikeSpam(message)) return Response.json({ ok: true });
  if (!hasDb()) return Response.json({ error: "Feedback isn't set up yet. Please try again later." }, { status: 503 });

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const salt = process.env.BETTER_AUTH_SECRET ?? process.env.CRON_SECRET ?? "tjb";
  const ipHash = createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);

  const sql = await readyDb();
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from feedback where ip_hash = ${ipHash} and created_at > now() - interval '1 hour'`;
  if (n >= PER_HOUR) return Response.json({ error: "Thanks! You've sent a lot in the last hour. Please try again later." }, { status: 429 });

  const user = await currentUser(h).catch(() => null);
  await sql`
    insert into feedback (kind, message, email, user_id, page, user_agent, ip_hash)
    values (${kind}, ${message}, ${email ?? user?.email ?? null}, ${user?.id ?? null}, ${page}, ${(h.get("user-agent") ?? "").slice(0, 300) || null}, ${ipHash})`;
  return Response.json({ ok: true });
}
