import { headers } from "next/headers";
import { FEATURES } from "../features";
import { currentUser } from "./auth";

export const noStore = { "Cache-Control": "private, no-store" };

/**
 * Common checks for the AI matching endpoints: the feature is on and someone is signed in.
 * Returns the user, or the Response to send instead.
 */
export async function aiUser(): Promise<{ id: string; email: string } | Response> {
  if (!FEATURES.aiMatch) return Response.json({ error: "Not found" }, { status: 404, headers: noStore });
  const user = await currentUser(await headers());
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401, headers: noStore });
  return user;
}

/** Same as aiUser, for resume tailoring (FEATURES.resumeTailor). */
export async function tailorUser(): Promise<{ id: string; email: string } | Response> {
  if (!FEATURES.resumeTailor) return Response.json({ error: "Not found" }, { status: 404, headers: noStore });
  const user = await currentUser(await headers());
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401, headers: noStore });
  return user;
}

/** Parses a small JSON body. A JSON content type can't be sent cross-site without a CORS preflight, which we never allow. */
export async function jsonBody<T>(req: Request, maxBytes: number): Promise<T | Response> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Expected JSON" }, { status: 415, headers: noStore });
  const text = await req.text();
  if (text.length > maxBytes) return Response.json({ error: "Too large" }, { status: 413, headers: noStore });
  try {
    return JSON.parse(text) as T;
  } catch {
    return Response.json({ error: "Bad JSON" }, { status: 400, headers: noStore });
  }
}
