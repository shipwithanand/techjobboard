// Resume tailoring (FEATURES.resumeTailor): rewrite the person's stored resume for one job.
import { applyAnswer, blocksForAi, coveredTerms, gapTerms, keepToResume } from "../tailor/apply";
import type { OutBlock, Tailored } from "../tailor/types";
import { AiCreditError, AiLimitError, shortenLines, tailorResume } from "./ai";
import { readyDb } from "./db";
import { getProfile } from "./profiles";
import { pdfBlocks } from "../tailor/pdf-layout";
import { pdfFit, type PdfFit } from "./pdf-keep";
import { getResumeBlocks, getResumeFile, putTailored } from "./resume-store";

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

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

/**
 * Skills and keywords to tailor to. Prefers the AI job read (job_ai): skills_must, skills_nice and, from
 * version 2, keywords. Without a v2 row the keywords are left empty and the tailoring call picks them
 * from the posting itself (same call, no extra cost); skills fall back to the keyword-matched ones.
 */
export function jobTerms(job: { must: string[]; nice: string[]; ai: Record<string, unknown> | null }) {
  const ai = job.ai;
  const must = strs(ai?.skills_must);
  const nice = strs(ai?.skills_nice);
  const v2 = Number(ai?.version ?? 1) >= 2;
  return {
    must: must.length ? must : job.must ?? [],
    nice: nice.length ? nice : job.nice ?? [],
    keywords: v2 ? strs(ai?.keywords).slice(0, 15) : [],
  };
}

export type TailorResult = { ok: true; tailored: Tailored; left: number } | { ok: false; status: number; error: string };

export async function tailorFor(userId: string, jobId: number): Promise<TailorResult> {
  let blocks = await getResumeBlocks(userId);
  if (!blocks?.length) return { ok: false, status: 409, error: "Add your resume first." };
  const sql = await readyDb();
  // to_jsonb(a): works before and after job_ai gets its version/keywords columns (AI job read v2).
  const [job] = await sql<{ title: string; company: string; description: string; requirements: string[]; must: string[]; nice: string[]; ai: Record<string, unknown> | null }[]>`
    select j.title, c.name as company, j.description, j.requirements, j.skills_must as must, j.skills_nice as nice,
      case when a.job_id is null then null else to_jsonb(a) end as ai
    from jobs j join companies c on c.id = j.company_id left join job_ai a on a.job_id = j.id where j.id = ${jobId}`;
  if (!job) return { ok: false, status: 404, error: "That job is gone." };
  if (!(await takeTailor(userId))) {
    return { ok: false, status: 429, error: `You've tailored ${TAILORS_PER_DAY} resumes today. You get ${TAILORS_PER_DAY} more tomorrow.` };
  }
  const terms = jobTerms(job);
  // PDF resumes keep their own design: each line gets a length budget, and nothing is added or moved.
  let fit: PdfFit | null = null;
  const file = await getResumeFile(userId).catch(() => null);
  if (file?.meta.kind === "pdf") {
    // Read the PDF again with today's reader: resumes saved earlier may have been split line by line.
    const fresh = await pdfBlocks(file.bytes.slice()).catch((e) => (console.error("pdf re-read failed", e), null));
    if (fresh && fresh.length >= blocks.length * 0.5) blocks = fresh;
  }
  if (file?.meta.kind === "pdf") fit = await pdfFit(file.bytes, blocks).catch((e) => (console.error("pdf fit failed", e), null));
  try {
    const text = [job.requirements.length ? `Requirements:\n- ${job.requirements.join("\n- ")}` : "", job.description].filter(Boolean).join("\n\n");
    const avoid = (await getProfile(userId).catch(() => null))?.avoidSkills ?? [];
    const answer = await tailorResume(
      blocksForAi(blocks, fit?.budgets),
      { title: job.title, company: job.company, mustHave: terms.must, niceToHave: terms.nice, keywords: terms.keywords, text },
      { keepLayout: !!fit, avoid },
    );
    // Never new bullets: they can only say something the resume doesn't.
    const allTerms = [...terms.must, ...terms.nice, ...terms.keywords];
    const aiGaps = (answer.gaps ?? []).map((k) => String(k).trim()).filter((k) => k && k.length <= 40);
    const applied = applyAnswer(blocks, { ...answer, additions: [] }, { keepLayout: !!fit });
    const kept = keepToResume(blocks, applied, [...allTerms, ...aiGaps], avoid);
    const out = kept.blocks;
    if (fit) await fitRewrites(out, fit);
    const covered = coveredTerms(allTerms, out);
    const avoidKeys = new Set(avoid.map((a) => a.toLowerCase()));
    const gaps = [...new Set([...gapTerms(allTerms, blocks), ...aiGaps.filter((g) => gapTerms([g], blocks).length), ...kept.removed])]
      .filter((g) => !avoidKeys.has(g.toLowerCase()))
      .slice(0, 15);
    const tailored: Tailored = {
      jobId,
      blocks: out,
      gaps,
      keywords: terms.keywords.length && covered.length >= 3 ? covered : (answer.keywords ?? []).map((k) => String(k).trim()).filter((k) => k && k.length <= 40 && !gaps.includes(k)).slice(0, 15),
      coverNote: String(answer.cover_note ?? "").trim().slice(0, 2000),
      createdAt: new Date().toISOString(),
    };
    await putTailored(userId, tailored);
    return { ok: true, tailored, left: await tailorsLeft(userId) };
  } catch (e) {
    await giveBack(userId).catch(() => undefined);
    if (e instanceof AiLimitError) return { ok: false, status: 429, error: e.message };
    if (e instanceof AiCreditError) return { ok: false, status: 503, error: e.message };
    const msg = e instanceof Error ? e.message : String(e);
    console.error("tailor failed", msg);
    if (msg.includes("ANTHROPIC_API_KEY")) return { ok: false, status: 503, error: "Resume tailoring isn't switched on for this site yet." };
    return { ok: false, status: 502, error: "The AI couldn't tailor your resume just now. Try again in a minute." };
  }
}

/**
 * Rewrites that don't fit their space in the person's PDF get one more try, shorter; any still too
 * long keep their old words, so the preview matches the PDF the person downloads.
 */
async function fitRewrites(out: OutBlock[], fit: PdfFit) {
  const over = async () => {
    const bad: OutBlock[] = [];
    for (const b of out) if (b.change === "reworded" && (!fit.budgets[b.id] || !(await fit.fits(b.id, b.text)))) bad.push(b);
    return bad;
  };
  let bad = await over();
  if (!bad.length) return;
  // Lines we couldn't find on the page can't change at all; the rest get one shorter try.
  const short = await shortenLines(bad.filter((b) => fit.budgets[b.id]).map((b) => ({ id: b.id, text: b.text, max: Math.round((fit.budgets[b.id] ?? b.text.length) * 0.95) }))).catch(() => []);
  for (const r of short) {
    const b = bad.find((x) => x.id === r.id);
    const text = String(r.text ?? "").replace(/\s+/g, " ").trim();
    if (b && text) b.text = text;
  }
  bad = await over();
  for (const b of bad) {
    b.text = b.was ?? b.text;
    b.change = "same";
    delete b.was;
  }
}
