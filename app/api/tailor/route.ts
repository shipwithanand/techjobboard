import { jsonBody, noStore, tailorUser } from "@/lib/server/api-guard";
import { getResumeMeta, getTailored, putTailored } from "@/lib/server/resume-store";
import { tailorFor, tailorsLeft } from "@/lib/server/tailor";
import { cleanBlocks } from "@/lib/tailor/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const jobIdOf = (v: unknown) => {
  const id = Number(v);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** ?jobId= -> { resume, tailored, left }: what the tailor window opens with. */
export async function GET(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  const id = jobIdOf(new URL(req.url).searchParams.get("jobId"));
  if (!id) return Response.json({ error: "Bad job" }, { status: 400, headers: noStore });
  const [resume, tailored, left] = await Promise.all([getResumeMeta(user.id), getTailored(user.id, id), tailorsLeft(user.id)]);
  return Response.json({ resume, tailored, left }, { headers: noStore });
}

/** { jobId } -> { tailored, left }: the AI rewrites the saved resume for this job (counts toward the daily limit). */
export async function POST(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ jobId?: unknown }>(req, 1000);
  if (body instanceof Response) return body;
  const id = jobIdOf(body.jobId);
  if (!id) return Response.json({ error: "Bad job" }, { status: 400, headers: noStore });
  const r = await tailorFor(user.id, id);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: noStore });
  return Response.json({ tailored: r.tailored, left: r.left }, { headers: noStore });
}

/** { jobId, blocks, coverNote } : saves the person's own edits to a tailored resume. */
export async function PUT(req: Request) {
  const user = await tailorUser();
  if (user instanceof Response) return user;
  const body = await jsonBody<{ jobId?: unknown; blocks?: unknown; coverNote?: unknown }>(req, 300_000);
  if (body instanceof Response) return body;
  const id = jobIdOf(body.jobId);
  const blocks = cleanBlocks(body.blocks, 450);
  const prev = id ? await getTailored(user.id, id) : null;
  if (!id || !blocks || !prev) return Response.json({ error: "Nothing to save" }, { status: 400, headers: noStore });
  await putTailored(user.id, { ...prev, blocks, coverNote: typeof body.coverNote === "string" ? body.coverNote.slice(0, 4000) : prev.coverNote });
  return Response.json({ ok: true }, { headers: noStore });
}
