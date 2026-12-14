// The actions we count in PostHog (anonymous, cookieless). Browser kinds go through lib/track.ts;
// sign-ups and alerts are sent from the server (lib/server/events.ts). Alert email clicks are
// counted from the utm_* tags on email links, which PostHog reads from the page view.

export const CLIENT_KINDS = ["apply", "search", "save", "hide", "report", "match_like", "match_dislike", "match_undo", "tailor", "tailor_download"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
export type ServerKind = "signup" | "alert";

export const SEARCH_MAX = 160;

/** Short, single-line search summary for the "search" event. */
export const searchSummary = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX);

/** Tags a link in an alert email, so PostHog counts the click (utm_source=alert_email). */
export function emailLink(site: string, path: string, content: "job" | "search" | "matches"): string {
  const u = new URL(path, site);
  u.searchParams.set("utm_source", "alert_email");
  u.searchParams.set("utm_medium", "email");
  u.searchParams.set("utm_content", content);
  return u.toString();
}
