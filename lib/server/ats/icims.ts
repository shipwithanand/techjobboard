// iCIMS career sites: https://{portal}-{customer}.icims.com, e.g. careers-axway.icims.com.
// Our board name is the subdomain ("careers-axway"); one employer can have several portals
// (careers-x, apac-x ...), each its own board.
//
// Every portal publishes, with no login:
//   GET /sitemap.xml                       every open job: <loc>/jobs/{id}/{slug}/job</loc> + <lastmod>
//   GET /jobs/{id}/{slug}/job?in_iframe=1  the job page, with a schema.org JobPosting JSON-LD block
//                                          (the block Google for Jobs reads)
// robots.txt allows both (it only shuts out login/apply/referral/talent-network pages) and
// points to the sitemap.
//
// Being polite:
// - robots.txt is read once per portal; a portal that disallows /jobs/ is never read.
// - all iCIMS requests share one queue: at most ICIMS_CONCURRENCY at a time, ICIMS_GAP_MS apart.
// - the sitemap's job links carry the title, so non-software jobs are dropped before any job
//   page is read; job pages are read only for jobs we don't hold yet (ctx.known), at most
//   ICIMS_MAX_DETAILS per company per run (the rest come on the next run).
// - 429/5xx answers are retried with growing pauses.
//
// Dates: the JSON-LD datePosted is not the real one (it is always the request time minus two
// years), so the sitemap's lastmod is used as the posted date.
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { pickBand, type PayBand } from "../pay";
import { parseRobots } from "./workday";
import { AtsError, UA, toDate, type FetchContext, type Posting } from "./types";

const BOARD = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MAX_DETAILS = Number(process.env.ICIMS_MAX_DETAILS ?? 200);
const CONCURRENCY = Number(process.env.ICIMS_CONCURRENCY ?? 2);
const GAP_MS = Number(process.env.ICIMS_GAP_MS ?? 500);
const retryBaseMs = () => Number(process.env.ICIMS_RETRY_BASE_MS ?? 10_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const icimsHost = (board: string) => `https://${board}.icims.com`;

function checkBoard(board: string): string {
  const b = board.toLowerCase();
  if (!BOARD.test(b)) throw new AtsError(`not an iCIMS board name: ${board}`, 404);
  return b;
}

// ---------------------------------------------------------------------------
// One shared, slow queue for every iCIMS request in this process.

let active = 0;
let nextStart = 0;
const waiting: (() => void)[] = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    const wait = nextStart - Date.now();
    nextStart = Math.max(nextStart, Date.now()) + GAP_MS;
    if (wait > 0) await sleep(wait);
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

async function icimsGet(url: string, accept: string, tries = 3): Promise<string> {
  const host = new URL(url).host;
  for (let i = 0; ; i++) {
    const res = await slot(async () => {
      try {
        return await fetch(url, { headers: { "user-agent": UA, accept, "accept-language": "en-US" }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
      } catch (e) {
        return e as Error;
      }
    });
    const retry = res instanceof Error || res.status === 429 || res.status >= 500;
    if (retry && i < tries - 1) {
      await sleep(retryBaseMs() * 3 ** i);
      continue;
    }
    if (res instanceof Error) throw new AtsError(`fetch failed: ${res.message}`, null);
    // A portal that no longer exists answers 404 "Site Not Found".
    if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${host}`, res.status);
    return await res.text();
  }
}

// ---------------------------------------------------------------------------
// robots.txt

const robotsCache = new Map<string, Promise<string[]>>();

/** True when robots.txt lets us read the sitemap and the job pages. */
export function icimsRobotsAllows(disallow: string[]): boolean {
  const paths = ["/sitemap.xml", "/jobs/1/x/job"];
  return !disallow.some((d) => {
    if (d === "/") return true;
    // "/jobs/*login" style rules: a wildcard in the middle; match it as a pattern.
    const rx = new RegExp(`^${d.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}`, "i");
    return paths.some((p) => rx.test(p));
  });
}

async function checkRobots(board: string): Promise<void> {
  const host = icimsHost(board);
  let p = robotsCache.get(host);
  if (!p) {
    p = icimsGet(`${host}/robots.txt`, "text/plain", 2)
      .then((t) => parseRobots(t))
      .catch((e) => {
        // A dead portal answers 404 here too: let the sitemap request report it.
        if (e instanceof AtsError && e.status !== null && e.status >= 500) robotsCache.delete(host);
        return [] as string[];
      });
    robotsCache.set(host, p);
  }
  if (!icimsRobotsAllows(await p)) throw new AtsError(`robots.txt disallows job pages on ${new URL(host).host}`, 403);
}

// ---------------------------------------------------------------------------
// Sitemap

export interface IcJob {
  id: string;
  /** Title read from the link: "senior-software-engineer%2c-platform" -> "senior software engineer, platform". */
  title: string;
  url: string;
  lastmod: Date | null;
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const unescapeXml = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

/** Job links in a sitemap (one entry per job id). */
export function parseIcimsSitemap(xml: string, board: string): IcJob[] {
  const out = new Map<string, IcJob>();
  const host = `${board}.icims.com`;
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(m[1])?.[1];
    if (!loc) continue;
    let u: URL;
    try {
      u = new URL(unescapeXml(loc));
    } catch {
      continue;
    }
    if (u.hostname.toLowerCase() !== host) continue;
    const j = /^\/jobs\/(\d+)\/([^/]+)\/job\/?$/.exec(u.pathname);
    if (!j || out.has(j[1])) continue;
    const title = decode(j[2]).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    out.set(j[1], { id: j[1], title, url: `https://${host}/jobs/${j[1]}/${j[2]}/job`, lastmod: toDate(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(m[1])?.[1]) });
  }
  return [...out.values()];
}

/** The portal's open jobs, from its sitemap. */
export async function listIcims(board: string): Promise<IcJob[]> {
  const b = checkBoard(board);
  await checkRobots(b);
  const xml = await icimsGet(`${icimsHost(b)}/sitemap.xml`, "application/xml,text/xml");
  if (!/<urlset[\s>]/.test(xml)) throw new AtsError(`no sitemap on ${b}.icims.com`, 404);
  return parseIcimsSitemap(xml, b);
}

const fromList = (j: IcJob): Posting => ({
  atsJobId: j.id,
  title: j.title,
  html: "",
  locations: [],
  department: null,
  workplace: null,
  postedAt: j.lastmod,
  applyUrl: j.url,
  postingUrl: j.url,
  pay: null,
  employmentType: null,
});

/**
 * Tech jobs from the sitemap alone, no job pages (the verifier judges boards with this).
 * The sitemap has no locations, so US-only is applied when the jobs are collected.
 */
export async function listIcimsPostings(board: string): Promise<Posting[]> {
  const all = await listIcims(board);
  return Object.assign(all.map(fromList), { feedSize: all.length });
}

export async function fetchIcims(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const all = await listIcims(board);
  const keep = all.filter((j) => classifyFamily(j.title));
  const out: Posting[] = [];
  const toRead: IcJob[] = [];
  for (const j of keep) {
    if (ctx.known?.has(j.id)) out.push({ ...fromList(j), unchanged: true });
    else toRead.push(j);
  }
  // Over the cap: the rest are read on a later run.
  const batch = toRead.slice(0, MAX_DETAILS);
  if (toRead.length > batch.length) console.log(`icims ${board}: ${toRead.length - batch.length} more job pages left for the next run`);
  const details = await Promise.all(
    batch.map(async (j) => {
      try {
        return mapIcims(parseJobPosting(await icimsGet(`${j.url}?in_iframe=1`, "text/html")), j);
      } catch {
        // Gone since the sitemap was made, or the page failed: left out now, tried again next run.
        return null;
      }
    }),
  );
  for (const d of details) if (d) out.push(d);
  return Object.assign(out, { feedSize: all.length });
}

// ---------------------------------------------------------------------------
// Job page

interface LdAddress {
  addressLocality?: string;
  addressRegion?: string;
  addressCountry?: string | { name?: string };
}
export interface IcLd {
  "@type"?: string;
  title?: string;
  description?: string;
  datePosted?: string;
  employmentType?: string | string[];
  occupationalCategory?: string;
  jobLocationType?: string;
  hiringOrganization?: { name?: string };
  jobLocation?: { address?: LdAddress } | { address?: LdAddress }[];
  applicantLocationRequirements?: { name?: string } | { name?: string }[];
  baseSalary?: { currency?: string; value?: { minValue?: number | string; maxValue?: number | string; value?: number | string; unitText?: string } };
}

/** The page's JobPosting JSON-LD block. */
export function parseJobPosting(html: string): IcLd {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1]) as IcLd | IcLd[];
      const ld = (Array.isArray(v) ? v : [v]).find((x) => x?.["@type"] === "JobPosting");
      if (ld) return ld;
    } catch {
      /* next block */
    }
  }
  throw new AtsError("no job data on the page", null);
}

// iCIMS fills empty fields with "UNAVAILABLE".
const val = (s: unknown): string => {
  const t = typeof s === "string" ? s.trim() : "";
  return !t || /^unavailable$/i.test(t) ? "" : t;
};

const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " })[e] ?? _);

function locationsOf(ld: IcLd): string[] {
  const out: string[] = [];
  const places = Array.isArray(ld.jobLocation) ? ld.jobLocation : ld.jobLocation ? [ld.jobLocation] : [];
  for (const p of places) {
    const a = p?.address ?? {};
    const country = val(typeof a.addressCountry === "object" ? a.addressCountry?.name : a.addressCountry);
    const us = /^(us|usa|united states( of america)?)$/i.test(country);
    const parts = [val(a.addressLocality), val(a.addressRegion), us ? "" : country].filter(Boolean);
    // A bare "US" means somewhere in the US.
    const loc = parts.length ? parts.join(", ") : us ? "United States" : "";
    if (loc && !out.includes(loc)) out.push(loc);
  }
  if (/telecommute/i.test(ld.jobLocationType ?? "")) {
    const reqs = Array.isArray(ld.applicantLocationRequirements) ? ld.applicantLocationRequirements : ld.applicantLocationRequirements ? [ld.applicantLocationRequirements] : [];
    const where = reqs.map((r) => val(r?.name)).filter(Boolean);
    out.unshift(where.length ? `Remote - ${where[0]}` : "Remote");
  }
  return out.slice(0, 6);
}

function payOf(ld: IcLd, locations: string[]): [number, number] | null {
  const s = ld.baseSalary;
  if (!s || (s.currency && s.currency !== "USD")) return null;
  const v = s.value ?? {};
  const lo = Number(v.minValue ?? v.value);
  const hi = Number(v.maxValue ?? v.minValue ?? v.value);
  if (!lo || !hi) return null;
  const unit = (v.unitText ?? "").toUpperCase();
  const yearly = unit === "YEAR" ? 1 : unit === "HOUR" ? 2080 : 0;
  if (!yearly) return null;
  const bands: PayBand[] = [{ lo: (lo * yearly) / 1000, hi: (hi * yearly) / 1000, label: "", before: "" }];
  return pickBand(bands, locations);
}

export function mapIcims(ld: IcLd, j: IcJob): Posting {
  const locations = locationsOf(ld);
  const workplace: WorkSetting | null = /telecommute/i.test(ld.jobLocationType ?? "") ? "Remote" : null;
  const types = (Array.isArray(ld.employmentType) ? ld.employmentType : [ld.employmentType ?? ""]).map(val).filter((t) => t && !/^other$/i.test(t));
  return {
    atsJobId: j.id,
    title: decodeEntities(val(ld.title) || j.title),
    html: ld.description ?? "",
    locations,
    department: val(ld.occupationalCategory) || null,
    workplace,
    postedAt: j.lastmod,
    applyUrl: j.url,
    postingUrl: j.url,
    pay: payOf(ld, locations),
    employmentType: types[0] ?? null,
  };
}

/** The company's display name, from one job page's hiring organization. */
export async function icimsName(board: string): Promise<string | null> {
  const [first] = await listIcims(board);
  if (!first) return null;
  const ld = parseJobPosting(await icimsGet(`${first.url}?in_iframe=1`, "text/html", 2));
  return val(ld.hiringOrganization?.name) || null;
}
