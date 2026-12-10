import { headers } from "next/headers";
import { currentUser } from "@/lib/server/auth";
import { applyUserOp, getUserData, mergeUserData, type UserOp } from "@/lib/server/users";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

/** The signed-in person's saved jobs, hidden companies and alerts. */
export async function GET() {
  const user = await currentUser(await headers());
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401, headers: noStore });
  return Response.json(await getUserData(user.id), { headers: noStore });
}

/**
 * { merge: { saved, hidden, alerts } }  copy this browser's signed-out data into the account (first sign-in)
 * { op: "save" | "hide" | "alert.add" | "alert.update" | "alert.delete", ... }  one change
 */
export async function POST(req: Request) {
  const user = await currentUser(await headers());
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401, headers: noStore });
  // A JSON content type can't be sent cross-site without a CORS preflight, which we never allow.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Expected JSON" }, { status: 415 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 512_000) return Response.json({ error: "Too large" }, { status: 413 });
  let body: { merge?: Record<string, unknown> } & Partial<UserOp>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad JSON" }, { status: 400 });
  }
  if (body.merge) return Response.json(await mergeUserData(user.id, body.merge), { headers: noStore });
  const ok = await applyUserOp(user.id, body as UserOp);
  return Response.json({ ok }, { status: ok ? 200 : 400, headers: noStore });
}
