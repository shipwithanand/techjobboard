// Resume tailoring (FEATURES.resumeTailor): rewrite the person's stored resume for one job.
import { applyAnswer, blocksForAi } from "../tailor/apply";
import type { Tailored } from "../tailor/types";
import { AiLimitError, tailorResume } from "./ai";
import { readyDb } from "./db";
import { getResumeBlocks, putTailored } from "./resume-store";

/** Tailored resumes one person may make per day. */
export const TAILORS_PER_DAY = Number(process.env.AI_TAILORS_PER_DAY ?? 5);

export async function tailorsLeft(userId: string): Promise<number> {
  const sql = await readyDb();
  const [r] = await sql<{ calls: number }[]>`select calls from user_ai_calls where user_id = ${userId} and day = current_date and kind = 'tailor'`;
  return Math.max(0, TAILORS_PER_DAY - (r?.calls ?? 0));
}

async function takeTailor(userId: string): Promise<boolean> {
  const sql = await readyDb();
  const r = await sql`insert into user_ai_calls (user_id, day, kind, calls) values (${userId}, current_date, 'tailor', 1)
    on conflict (user_id, day, kind) do update set calls = user_ai_calls.calls + 1 where user_ai_calls.calls < ${TAILORS_PER_DAY}`;
  return r.count > 0;
}
async function giveBack(userId: string) {
  const sql = await readyDb();
  await sql`update user_ai_calls set calls = greatest(0, calls - 1) where user_id = ${userId} and day = current_date and kind = 'tailor'`;
}

export type TailorResult = { ok: true; tailored: Tailored; left: number } | { ok: false; status: number; error: string };

export async function tailorFor(userId: string, jobId: number): Promise<TailorResult> {
  const blocks = await getResumeBlocks(userId);
  if (!blocks?.length) return { ok: false, status: 409, error: "Add your resume first." };
  const sql = await readyDb();
  const [job] = await sql<{ title: string; company: string; description: string; requirements: string[]; must: string[]; nice: string[] }[]>`
    select j.title, c.name as company, j.description, j.requirements,
      coalesce(nullif(a.skills_must, '{}'), j.skills_must) as must, coalesce(nullif(a.skills_nice, '{}'), j.skills_nice) as nice
    from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id where j.id = ${jobId}`;
  if (!job) return { ok: false, status: 404, error: "That job is gone." };
  if (!(await takeTailor(userId))) {
    return { ok: false, status: 429, error: `You've tailored ${TAILORS_PER_DAY} resumes today. You get ${TAILORS_PER_DAY} more tomorrow.` };
  }
  try {
    const text = [job.requirements.length ? `Requirements:\n- ${job.requirements.join("\n- ")}` : "", job.description].filter(Boolean).join("\n\n");
    const answer = await tailorResume(blocksForAi(blocks), { title: job.title, company: job.company, mustHave: job.must, niceToHave: job.nice, text });
    const tailored: Tailored = {
      jobId,
      blocks: applyAnswer(blocks, answer),
      keywords: (answer.keywords ?? []).map((k) => String(k).trim()).filter((k) => k && k.length <= 40).slice(0, 15),
      coverNote: String(answer.cover_note ?? "").trim().slice(0, 2000),
      createdAt: new Date().toISOString(),
    };
    await putTailored(userId, tailored);
    return { ok: true, tailored, left: await tailorsLeft(userId) };
  } catch (e) {
    await giveBack(userId).catch(() => undefined);
    if (e instanceof AiLimitError) return { ok: false, status: 429, error: e.message };
    const msg = e instanceof Error ? e.message : String(e);
    console.error("tailor failed", msg);
    if (msg.includes("ANTHROPIC_API_KEY")) return { ok: false, status: 503, error: "Resume tailoring isn't switched on for this site yet." };
    return { ok: false, status: 502, error: "The AI couldn't tailor your resume just now. Try again in a minute." };
  }
}
