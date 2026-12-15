// Keeps the owner's own visits, test runs and preview deployments out of the visitor numbers
// (Vercel Web Analytics, Speed Insights and PostHog). Opening /no-track on a device sets a flag in
// that browser; from then on nothing from that browser is counted. Browser-only helpers.

export const NO_TRACK_PATH = "/no-track";
const KEY = "tjb-no-track";
export const BOT_UA = /bot\b|crawl|spider|slurp|HeadlessChrome|Lighthouse|Playwright|PhantomJS|Google-InspectionTool|GoogleOther|facebookexternalhit|BingPreview/i;
// Also a cookie, so server-side counts (sign-up, alert created) can skip this browser too.
export const NO_TRACK_COOKIE = "tjb_no_track";

/**
 * True for a browser whose clock is set to UTC. Real US job seekers' browsers use their local
 * time zone; cloud and server browsers (our own checks, test agents, scrapers) run on UTC and
 * start with empty storage every session, so /no-track can't stick there.
 */
export function utcClock(tz: string | undefined): boolean {
  return !!tz && /^(Etc\/)?(UTC|UCT|GMT|Universal|Zulu|Greenwich)(\+0|-0|0)?$/i.test(tz);
}

/** True when this visit must not be counted. */
export function analyticsOff(): boolean {
  if (typeof window === "undefined") return true;
  // Preview deployments and local runs: only the live site counts.
  const env = process.env.NEXT_PUBLIC_VERCEL_ENV;
  if (env && env !== "production") return true;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return true;
  // Automated browsers (Playwright, Puppeteer, Lighthouse, headless checks) and search engine
  // crawlers that run the page's scripts (Googlebot renders every job page in the sitemap).
  if (navigator.webdriver || BOT_UA.test(navigator.userAgent)) return true;
  try {
    if (utcClock(Intl.DateTimeFormat().resolvedOptions().timeZone)) return true;
  } catch {}
  // The switch page itself is never counted, even on the first visit.
  if (location.pathname === NO_TRACK_PATH) return true;
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** True when this browser has been switched off with /no-track. */
export function deviceSwitchedOff(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setDeviceSwitchedOff(off: boolean): void {
  try {
    if (off) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {}
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = off
    ? `${NO_TRACK_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax${secure}`
    : `${NO_TRACK_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
}

// A real person doesn't open more than about 40 pages in 5 minutes. Past that it's a script or a
// stuck tab, so further page views from this browser are dropped until it slows down.
const BURST_KEY = "tjb-pv-times";
const BURST_MAX = 40;
const BURST_WINDOW_MS = 5 * 60 * 1000;

/** Records one page view; true when this browser is over the burst limit and it should be dropped. */
export function pageViewBurst(now = Date.now()): boolean {
  try {
    const recent = (JSON.parse(localStorage.getItem(BURST_KEY) || "[]") as number[]).filter((t) => now - t < BURST_WINDOW_MS);
    recent.push(now);
    localStorage.setItem(BURST_KEY, JSON.stringify(recent.slice(-BURST_MAX - 1)));
    return recent.length > BURST_MAX;
  } catch {
    return false;
  }
}
