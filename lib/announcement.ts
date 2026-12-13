// The banner at the very top of every page. Edit the text here.
// Change `id` whenever you change the message, so people who closed the old one see the new one.
// Set `show: false` to hide the banner everywhere.
export const ANNOUNCEMENT = {
  show: true,
  id: "2026-12-alerts-live",
  label: "New",
  message: "Email alerts are here. Save a search and we'll send you new matching jobs. Resume matching is coming soon.",
} as const;

export const ANNOUNCEMENT_KEY = "tjb:announcement-dismissed";

/**
 * Runs in <head> before the first paint. The banner is part of the server HTML (so it doesn't push the
 * page down after it loads, which Google counts as layout shift); this hides it at once for people who closed it.
 */
export const ANNOUNCEMENT_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(ANNOUNCEMENT_KEY)})===${JSON.stringify(ANNOUNCEMENT.id)})document.documentElement.classList.add("announce-off")}catch(e){}})()`;
