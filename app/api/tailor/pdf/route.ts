import { jsonBody, noStore, tailorUser } from "@/lib/server/api-guard";
import { keepPagePdf } from "@/lib/server/pdf-keep";
import { getResumeFile } from "@/lib/server/resume-store";
import { cleanBlocks } from "@/lib/tailor/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * { blocks } -> the person's own PDF resume with the tailored words in place (same design).
 * X-Tailor-Missed: rewritten lines that didn't fit their space and kept their old words.
 * 422 when the PDF can't be edited this way (the browser then rebuilds it instead).
 */
export async function POST(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ blocks?: unknown }>(req, 300_000);
  if (body instanceof Response) return body;
  const blocks = cleanBlocks(body.blocks, 450);
  if (!blocks) return Response.json({ error: "Nothing to download" }, { status: 400, headers: noStore });
  const f = await getResumeFile(user.id);
  if (!f || f.meta.kind !== "pdf") return Response.json({ error: "No PDF resume saved" }, { status: 404, headers: noStore });
  try {
    const r = await keepPagePdf(f.bytes, blocks);
    return new Response(r.bytes as unknown as BodyInit, {
      headers: { ...noStore, "Content-Type": "application/pdf", "X-Tailor-Placed": String(r.placed), "X-Tailor-Missed": String(r.missed) },
    });
  } catch (e) {
    console.error("keep-page pdf failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "This PDF can't be edited in place" }, { status: 422, headers: noStore });
  }
}
