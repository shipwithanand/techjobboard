import { jsonBody, noStore, tailorUser } from "@/lib/server/api-guard";
import { MAX_RESUME_BYTES, MIME, deleteResume, getResumeFile, getResumeMeta, saveResume } from "@/lib/server/resume-store";
import { cleanBlocks, type ResumeKind } from "@/lib/tailor/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The person's saved resume: { resume: { name, kind, size, uploadedAt } | null }. ?download=1 sends the file itself. */
export async function GET(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  if (new URL(req.url).searchParams.get("download") !== "1") return Response.json({ resume: await getResumeMeta(user.id) }, { headers: noStore });
  const f = await getResumeFile(user.id);
  if (!f) return Response.json({ error: "No resume saved" }, { status: 404, headers: noStore });
  return new Response(f.bytes as unknown as BodyInit, {
    headers: { ...noStore, "Content-Type": MIME[f.meta.kind], "Content-Disposition": `attachment; filename="${f.meta.name.replace(/[^\w .-]/g, "_")}"` },
  });
}

/**
 * Save a resume file, replacing the old one: { name, kind: docx|pdf|text, data: base64, blocks }.
 * The browser reads the file's lines and look (lib/tailor) and sends them with it. JSON only, so
 * other sites can't post here.
 */
export async function POST(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ name?: unknown; kind?: unknown; data?: unknown; blocks?: unknown }>(req, Math.ceil(MAX_RESUME_BYTES * 1.4) + 400_000);
  if (body instanceof Response) return body;
  const kind = (["docx", "pdf", "text"] as const).includes(body.kind as ResumeKind) ? (body.kind as ResumeKind) : null;
  const blocks = cleanBlocks(body.blocks);
  const bytes = typeof body.data === "string" ? new Uint8Array(Buffer.from(body.data, "base64")) : null;
  if (!kind || !blocks || !bytes?.length) return Response.json({ error: "That file couldn't be read." }, { status: 400, headers: noStore });
  if (bytes.length > MAX_RESUME_BYTES) return Response.json({ error: "Resumes up to 3 MB, please." }, { status: 413, headers: noStore });
  const ok = kind === "pdf" ? String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-" : kind === "docx" ? bytes[0] === 0x50 && bytes[1] === 0x4b : true;
  if (!ok) return Response.json({ error: "That file doesn't look like a resume file." }, { status: 400, headers: noStore });
  const name = String(body.name ?? "Resume").replace(/[\\/\r\n"]/g, "").slice(0, 120) || "Resume";
  const resume = await saveResume(user.id, { name, kind, bytes, blocks: blocks.map(({ change: _c, was: _w, ...b }) => b) });
  return Response.json({ resume }, { headers: noStore });
}

/** "Delete my resume": the file, its text and every tailored version. */
export async function DELETE() {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  await deleteResume(user.id);
  return Response.json({ ok: true }, { headers: noStore });
}
