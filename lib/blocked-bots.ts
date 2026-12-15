// Crawlers we turn away. They are SEO-tool and data-mining bots: they send no job seekers, but
// they walk every job page and every share picture, and each visit runs a Vercel Function.
// On Dec 14 AhrefsBot alone was ~95% of all function calls (~1h of CPU a day, Hobby includes 4h
// a month). Search engines (Google, Bing, DuckDuckGo, Apple) and link-preview bots (Slack, X,
// LinkedIn, Reddit, iMessage) are NOT on this list.
//
// Used twice: robots.txt asks them to stay away (polite bots obey within a day), and
// next.config.ts redirects them to /robots.txt at Vercel's edge, before any function runs, for
// the time until they re-read robots.txt and for bots that ignore it.
export const BLOCKED_BOTS = [
  "AhrefsBot",
  "AhrefsSiteAudit",
  "SemrushBot",
  "SiteAuditBot",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "Barkrowler",
  "serpstatbot",
  "SeekportBot",
  "MegaIndex",
  "PetalBot",
  "Bytespider",
] as const;

/** Regex source matching a User-Agent header that names a blocked bot (names as the bots spell them). */
export const BLOCKED_BOTS_UA = `.*(${BLOCKED_BOTS.join("|")}).*`;
