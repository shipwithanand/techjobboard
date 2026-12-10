// Shared rules for the Feedback form (browser and server).

export const FEEDBACK_KINDS = ["idea", "problem", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_MAX = 2000;
export const FEEDBACK_MIN = 3;

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  email: string | null;
  page: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Checks and cleans a submission. Returns an error message for the person, or the clean input. */
export function parseFeedback(body: unknown): { ok: true; value: FeedbackInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const kind = FEEDBACK_KINDS.includes(b.kind as FeedbackKind) ? (b.kind as FeedbackKind) : null;
  if (!kind) return { ok: false, error: "Pick a type." };
  const message = typeof b.message === "string" ? b.message.replace(/\r\n/g, "\n").trim() : "";
  if (message.length < FEEDBACK_MIN) return { ok: false, error: "Write a few words first." };
  if (message.length > FEEDBACK_MAX) return { ok: false, error: `Keep it under ${FEEDBACK_MAX.toLocaleString("en-US")} characters.` };
  const rawEmail = typeof b.email === "string" ? b.email.trim() : "";
  if (rawEmail && (rawEmail.length > 254 || !EMAIL_RE.test(rawEmail))) return { ok: false, error: "That email doesn't look right." };
  const page = typeof b.page === "string" && b.page.startsWith("/") ? b.page.slice(0, 500) : null;
  return { ok: true, value: { kind, message, email: rawEmail || null, page } };
}

/** Lots of links in one note is almost always spam. */
export const looksLikeSpam = (message: string) => (message.match(/https?:\/\//gi)?.length ?? 0) > 3;
