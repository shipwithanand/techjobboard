import { FEATURES } from "./features";

// The banner at the very top of every page. Edit the text here.
// Change `id` whenever you change the message, so people who closed the old one see the new one.
// Set `show: false` to hide the banner everywhere.
// The message follows which AI features are switched on, so it never announces one that's off.
const AI_MESSAGE =
  FEATURES.aiMatch && FEATURES.resumeTailor
    ? { id: "2026-12-ai-match-tailor", message: "Upload your resume to see your match % on every job, then tailor your resume to any job in one click. Free with an account." }
    : FEATURES.aiMatch
      ? { id: "2026-12-ai-match", message: "Upload your resume to see your match % on every job and get your top matches by email. Free with an account." }
      : FEATURES.resumeTailor
        ? { id: "2026-12-ai-tailor", message: "Tailor your resume to any job in one click: matched to the job's keywords, in your own layout. Free with an account." }
        : null;

export const ANNOUNCEMENT = {
  show: true,
  id: AI_MESSAGE?.id ?? "2026-12-alerts-live",
  label: "New",
  message: AI_MESSAGE?.message ?? "Email alerts are here. Save a search and we'll send you new matching jobs.",
} as const;

export const ANNOUNCEMENT_KEY = "tjb:announcement-dismissed";

/**
 * Runs in <head> before the first paint. The banner is part of the server HTML (so it doesn't push the
 * page down after it loads, which Google counts as layout shift); this hides it at once for people who closed it.
 */
export const ANNOUNCEMENT_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(ANNOUNCEMENT_KEY)})===${JSON.stringify(ANNOUNCEMENT.id)})document.documentElement.classList.add("announce-off")}catch(e){}})()`;
