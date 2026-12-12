import { cookies } from "next/headers";
import type { ServerKind } from "../events";
import { NO_TRACK_COOKIE } from "../no-track";

/**
 * Sends a server-side event (sign-up, alert created) to PostHog's capture API when
 * NEXT_PUBLIC_POSTHOG_KEY is set. Anonymous: no user id or email, and no person profile.
 * Never throws and gives up after 2 seconds: counting must not break the thing being counted.
 */
export async function logEvent(kind: ServerKind, properties: Record<string, string | number | boolean> = {}): Promise<void> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  // A browser switched off with /no-track (the owner). Outside a request (cron jobs) there are no cookies.
  try {
    if ((await cookies()).get(NO_TRACK_COOKIE)?.value === "1") return;
  } catch {}
  const host = (process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
  try {
    await fetch(`${host}/i/v0/e/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: kind,
        distinct_id: `server-${crypto.randomUUID()}`,
        properties: { ...properties, source: "server", $process_person_profile: false },
      }),
      signal: AbortSignal.timeout(2000),
    });
  } catch (err) {
    console.error("PostHog capture failed", kind, err);
  }
}
