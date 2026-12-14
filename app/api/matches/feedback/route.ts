import { aiUser, jsonBody, noStore } from "@/lib/server/api-guard";
import { cleanFeedback, listFeedback, saveFeedback } from "@/lib/server/match-feedback";

export const dynamic = "force-dynamic";

/** GET -> { feedback: { [jobId]: "like" | "dislike" } } : the signed-in person's reactions. */
export async function GET() {
  const user = await aiUser();
  if (user instanceof Response) return user;
  return Response.json({ feedback: await listFeedback(user.id) }, { headers: noStore });
}

/**
 * POST { jobId, verdict: "like" | "dislike" | null, reason?, avoid?, minPay? } -> { avoidSkills?, minPay? }
 * "More like this" / "Not for me" on a match; verdict null undoes it.
 */
export async function POST(req: Request) {
  const user = await aiUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<unknown>(req, 4000);
  if (body instanceof Response) return body;
  const f = cleanFeedback(body);
  if (!f) return Response.json({ error: "Bad feedback" }, { status: 400, headers: noStore });
  return Response.json(await saveFeedback(user.id, f), { headers: noStore });
}
