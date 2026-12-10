import { timingSafeEqual } from "node:crypto";

/** True when `key` matches FEEDBACK_ADMIN_KEY. With no key set, the inbox stays closed. */
export function isFeedbackAdmin(key: unknown): boolean {
  const want = process.env.FEEDBACK_ADMIN_KEY ?? "";
  if (want.length < 12 || typeof key !== "string") return false;
  const a = Buffer.from(key);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
