// "More like this" / "Not for me" on matches (AI matching). A reaction is saved per person and
// job; "Not for me" hides the job from their matches and email for good, and its reason can
// change the profile so the same kind of miss stops showing up:
//   stack    -> the skills they pick are added to "skills I'd rather skip" (jobs needing them are left out)
//   pay      -> their minimum pay goes up to what they pick
//   company  -> the company is hidden everywhere (same list as "Hide company" in search)
//   level, location, other -> just this job; with embeddings, it also steers what comes first
import { skillKey, MAX_AVOID } from "../ai-match";
import { readyDb } from "./db";
import { ensureUserTables } from "./users";

export const REASONS = ["level", "stack", "location", "pay", "company", "other"] as const;
export type Reason = (typeof REASONS)[number];
export type Verdict = "like" | "dislike";

export interface FeedbackInput {
  jobId: number;
  /** null removes the reaction (undo). */
  verdict: Verdict | null;
  reason?: Reason | null;
  /** reason "stack": skills to skip from now on. */
  avoid?: string[];
  /** reason "pay": new minimum pay, thousands of USD. */
  minPay?: number;
}

/** Checks untrusted input; null when it's not usable. */
export function cleanFeedback(x: unknown): FeedbackInput | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const jobId = Number(o.jobId);
  if (!Number.isSafeInteger(jobId) || jobId <= 0) return null;
  const verdict = o.verdict === "like" || o.verdict === "dislike" ? o.verdict : o.verdict === null ? null : undefined;
  if (verdict === undefined) return null;
  const reason = verdict === "dislike" && REASONS.includes(o.reason as Reason) ? (o.reason as Reason) : null;
  const avoid = reason === "stack" && Array.isArray(o.avoid)
    ? [...new Set(o.avoid.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter((s) => s && s.length <= 60))].slice(0, 10)
    : [];
  const minPay = reason === "pay" ? Math.max(0, Math.min(1000, Math.round(Number(o.minPay) || 0))) : 0;
  return { jobId, verdict, reason, avoid, minPay };
}

export interface FeedbackResult {
  /** The profile's skip list and minimum after the change, so the page can update without a reload. */
  avoidSkills?: string[];
  minPay?: number;
}

export async function saveFeedback(userId: string, f: FeedbackInput): Promise<FeedbackResult> {
  await ensureUserTables();
  const sql = await readyDb();
  if (f.verdict === null) {
    await sql`delete from user_job_feedback where user_id = ${userId} and job_id = ${f.jobId}`;
    return {};
  }
  const out: FeedbackResult = {};
  await sql.begin(async (tx) => {
    await tx`insert into user_job_feedback (user_id, job_id, verdict, reason) values (${userId}, ${f.jobId}, ${f.verdict}, ${f.reason ?? null})
      on conflict (user_id, job_id) do update set verdict = excluded.verdict, reason = excluded.reason, created_at = now()`;
    if (f.avoid?.length) {
      const [p] = await tx<{ avoid_skills: string[] }[]>`select avoid_skills from user_profiles where user_id = ${userId} for update`;
      if (p) {
        const have = new Set(p.avoid_skills.map(skillKey));
        const next = [...p.avoid_skills, ...f.avoid.filter((s) => !have.has(skillKey(s)))].slice(0, MAX_AVOID);
        await tx`update user_profiles set avoid_skills = ${next}, updated_at = now() where user_id = ${userId}`;
        out.avoidSkills = next;
      }
    }
    if (f.minPay) {
      const [p] = await tx<{ min_pay: number }[]>`update user_profiles set min_pay = greatest(min_pay, ${f.minPay}), updated_at = now() where user_id = ${userId} returning min_pay`;
      if (p) out.minPay = p.min_pay;
    }
  });
  return out;
}

/** Every reaction this person has made: job id -> verdict. */
export async function listFeedback(userId: string): Promise<Record<number, Verdict>> {
  await ensureUserTables();
  const sql = await readyDb();
  const rows = await sql<{ job_id: string; verdict: Verdict }[]>`select job_id, verdict from user_job_feedback where user_id = ${userId} order by created_at desc limit 2000`;
  return Object.fromEntries(rows.map((r) => [Number(r.job_id), r.verdict]));
}
