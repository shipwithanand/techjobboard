import { aiUser, jsonBody, noStore } from "@/lib/server/api-guard";
import { fitNote } from "@/lib/server/profiles";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** { jobId } -> { fit: string[], gaps: string[], tip } : "Why do I fit?" for one job. Cached per person and job. */
export async function POST(req: Request) {
  const user = await aiUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ jobId?: unknown }>(req, 1000);
  if (body instanceof Response) return body;
  const id = Number(body.jobId);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Bad job" }, { status: 400, headers: noStore });
  const r = await fitNote(user.id, id);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: noStore });
  return Response.json({ ...r.note, cached: r.cached }, { headers: noStore });
}
