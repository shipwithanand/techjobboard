import { MAX_RESUME_CHARS } from "@/lib/resume";
import { aiUser, jsonBody, noStore } from "@/lib/server/api-guard";
import { readResumeFor } from "@/lib/server/profiles";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * { text } -> what the AI read from a resume: { skills, years, level, roles, summary }.
 * The browser sends only the text (the file never leaves the device), and nothing is saved
 * here: onboarding saves the profile once the person has checked it.
 */
export async function POST(req: Request) {
  const user = await aiUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ text?: unknown }>(req, MAX_RESUME_CHARS * 2 + 1000);
  if (body instanceof Response) return body;
  const text = typeof body.text === "string" ? body.text.replace(/\s+\n/g, "\n").trim().slice(0, MAX_RESUME_CHARS) : "";
  if (text.length < 40) return Response.json({ error: "We couldn't find enough text in that resume." }, { status: 400, headers: noStore });
  const r = await readResumeFor(user.id, text);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: noStore });
  return Response.json(r.reading, { headers: noStore });
}
