// Workday career sites ({tenant}.{shard}.myworkdayjobs.com/{site}) are served by a public
// JSON feed, the same one the site's own search page calls:
//   POST https://{tenant}.{shard}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
//        {"appliedFacets": {...}, "limit": 20, "offset": N, "searchText": ""}
//   GET  https://{tenant}.{shard}.myworkdayjobs.com/wday/cxs/{tenant}/{site}{externalPath}
// The list gives 20 postings per request (more is refused) with title, location and path
// but no description, so each kept posting is fetched once more for its description.
//
// Our board name is "{tenant}.{shard}/{site}", e.g. "nvidia.wd5/NVIDIAExternalCareerSite".
//
// Being polite (Workday hosts thousands of employers on a few shards):
// - robots.txt is read once per host; a site it disallows is never fetched.
// - all Workday requests share one queue: at most WD_CONCURRENCY at a time, WD_GAP_MS apart.
// - the list is filtered to US jobs and tech titles before any description is fetched.
// - descriptions are fetched only for jobs we don't hold yet (ctx.known), at most
//   WD_MAX_DETAILS per company per run; the rest are picked up on the next run.
// - 429/503 answers are retried with growing pauses.
import { execFile } from "node:child_process";
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY, isUsLocation } from "../location";
import { AtsError, UA, toDate, type FetchContext, type Posting } from "./types";

export interface WdBoard {
  tenant: string;
  shard: string;
  site: string;
}

const BOARD = /^([a-z0-9][a-z0-9-]{0,62})\.(wd\d{1,3})\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})$/i;

export function parseWorkdayBoard(board: string): WdBoard | null {
  const m = BOARD.exec(board);
  return m ? { tenant: m[1].toLowerCase(), shard: m[2].toLowerCase(), site: m[3] } : null;
}

export const workdayHost = (b: WdBoard) => `https://${b.tenant}.${b.shard}.myworkdayjobs.com`;
const cxs = (b: WdBoard) => `${workdayHost(b)}/wday/cxs/${b.tenant}/${b.site}`;
/** The public careers page, for people. */
export const workdaySiteUrl = (b: WdBoard) => `${workdayHost(b)}/${b.site}`;

const PAGE = 20; // Workday refuses a bigger limit
const MAX_LIST = Number(process.env.WD_MAX_LIST ?? 3000);
const MAX_DETAILS = Number(process.env.WD_MAX_DETAILS ?? 250);
const CONCURRENCY = Number(process.env.WD_CONCURRENCY ?? 3);
const GAP_MS = Number(process.env.WD_GAP_MS ?? 300);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// One shared, slow queue for every Workday request in this process.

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

/**
 * Rate-limit breaker. When a Workday site keeps answering 429 even after waiting, later
 * requests to that site in this run fail at once instead of waiting again, and the company is
 * tried on a later run. Other Workday sites carry on: Dec 15 runs showed one tenant's 429
 * (PayPal) used to pause every Workday company for the whole run, although other tenants
 * answered fine. Only when several different sites say 429 in one run (the limit is then on
 * our address, not one site) does all of Workday pause.
 */
const retryBaseMs = () => Number(process.env.WD_RETRY_BASE_MS ?? 10_000);
const PAUSE_MS = Number(process.env.WD_PAUSE_MINUTES ?? 60) * 60_000;
/** Distinct sites answering 429 in one run before every Workday request pauses. */
const PAUSE_ALL_AFTER = Number(process.env.WD_PAUSE_ALL_AFTER ?? 3);
const hostPause = new Map<string, { until: number; reason: string }>();
let pausedUntil = 0;
let pauseReason = "";
/** Why Workday (or this Workday host, e.g. "paypal.wd1.myworkdayjobs.com") is paused, or null. */
export function workdayPaused(host?: string): string | null {
  if (Date.now() < pausedUntil) return pauseReason;
  if (host) {
    const p = hostPause.get(host.toLowerCase());
    if (p && Date.now() < p.until) return p.reason;
  }
  return null;
}
/** The host a board's requests go to, for workdayPaused(host). */
export function workdayBoardHost(board: string): string | null {
  const b = parseWorkdayBoard(board);
  return b ? new URL(workdayHost(b)).host : null;
}
function pauseHost(host: string, reason: string, ms: number) {
  hostPause.set(host.toLowerCase(), { until: Date.now() + ms, reason });
  const now = Date.now();
  const hosts = [...hostPause.values()].filter((p) => p.until > now).length;
  if (hosts >= PAUSE_ALL_AFTER) {
    pausedUntil = now + ms;
    pauseReason = `${hosts} Workday sites said 429; last: ${reason}`;
  }
}
/** For tests. */
export function resetWorkdayPause() {
  pausedUntil = 0;
  pauseReason = "";
  hostPause.clear();
}

function headersFor(url: string, json: boolean): Record<string, string> {
  // The same headers the site's own search page sends, plus our honest user agent.
  const u = new URL(url);
  const site = /\/wday\/cxs\/[^/]+\/([^/]+)/.exec(u.pathname)?.[1];
  return {
    "user-agent": UA,
    accept: "application/json",
    "accept-language": "en-US",
    ...(json ? { "content-type": "application/json", origin: u.origin } : {}),
    ...(site ? { referer: `${u.origin}/${site}` } : {}),
  };
}

// ---------------------------------------------------------------------------
// Transport. Cloudflare in front of Workday refuses Node's built-in fetch on sight (HTTP 429
// on the first request, from any network) but accepts curl with the very same request, user
// agent and headers (tested Dec 12 from a home connection). So Workday requests go through
// the curl command when it's installed: same honest TechJobBoardBot user agent, same pace,
// robots.txt still respected. WD_TRANSPORT=fetch switches back (tests use it).

interface HttpInit {
  method?: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
}

const MARK = "\n__TJB_CURL__";
let curlMissing = false;

function curlHttp(url: string, init: HttpInit): Promise<Response> {
  const args = ["-sS", "--compressed", "--max-time", String(Math.ceil(init.timeoutMs / 1000)), "-X", init.method ?? "GET"];
  for (const [k, v] of Object.entries(init.headers)) args.push("-H", `${k}: ${v}`);
  if (init.body != null) args.push("--data-binary", "@-");
  args.push("-w", `${MARK}%{http_code}${MARK}%{header_json}`, url);
  return new Promise((resolve, reject) => {
    const child = execFile("curl", args, { maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (err, stdout) => {
      if (err) return reject(err);
      const parts = stdout.split(MARK);
      const headerJson = parts.pop() ?? "{}";
      const status = Number(parts.pop());
      const text = parts.join(MARK);
      const headers = new Headers();
      try {
        for (const [k, v] of Object.entries(JSON.parse(headerJson) as Record<string, string[]>)) for (const x of v) headers.append(k, x);
      } catch {
        /* no headers */
      }
      if (!status) return reject(new Error("curl gave no HTTP status"));
      // 1xx/204/304 can't carry a body in a Response.
      resolve(new Response([101, 204, 205, 304].includes(status) ? null : text, { status, headers }));
    });
    if (init.body != null) child.stdin?.end(init.body);
  });
}

export async function wdHttp(url: string, init: HttpInit): Promise<Response> {
  if (process.env.WD_TRANSPORT !== "fetch" && !curlMissing) {
    try {
      return await curlHttp(url, init);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      curlMissing = true; // no curl here (e.g. on Vercel): fall back to fetch
    }
  }
  return fetch(url, { method: init.method ?? "GET", headers: init.headers, body: init.body, signal: AbortSignal.timeout(init.timeoutMs), cache: "no-store" });
}

async function wdFetch(url: string, init: { method?: string; body?: unknown; tries?: number } = {}): Promise<unknown> {
  const tries = init.tries ?? 3;
  const host = new URL(url).host;
  for (let i = 0; ; i++) {
    const paused = workdayPaused(host);
    if (paused) throw new AtsError(`HTTP 429 from ${host} (paused for this run: ${paused})`, 429);
    const res = await slot(async () => {
      try {
        return await wdHttp(url, {
          method: init.method ?? "GET",
          headers: headersFor(url, !!init.body),
          body: init.body ? JSON.stringify(init.body) : undefined,
          timeoutMs: 30_000,
        });
      } catch (e) {
        return e as Error;
      }
    });
    const retryAfter = !(res instanceof Error) ? Number(res.headers.get("retry-after")) || 0 : 0;
    const retry = res instanceof Error || res.status === 429 || res.status >= 500;
    // Wait 10 s, then 30 s (or what Retry-After asks, up to 2 minutes).
    if (retry && i < tries - 1 && retryAfter <= 120) {
      await sleep(Math.max(retryBaseMs() * 3 ** i, retryAfter * 1000));
      continue;
    }
    if (res instanceof Error) throw new AtsError(`fetch failed: ${res.message}`, null);
    if (res.status === 429) {
      const reason = `429 from ${host}${retryAfter ? `, retry-after ${retryAfter}s` : ""}${res.headers.get("server") ? `, server ${res.headers.get("server")}` : ""}`;
      pauseHost(host, reason, Math.max(PAUSE_MS, retryAfter * 1000));
      throw new AtsError(`HTTP 429 from ${host} (${reason})`, 429);
    }
    // Workday answers 422 for a tenant or site that doesn't exist.
    if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${host}`, res.status === 422 ? 404 : res.status);
    try {
      return await res.json();
    } catch {
      throw new AtsError("response was not JSON", res.status);
    }
  }
}

// ---------------------------------------------------------------------------
// robots.txt

const robotsCache = new Map<string, Promise<string[]>>();

/** Disallowed path prefixes for us (our own group if there is one, else "*"). */
export function parseRobots(text: string, agent = "techjobboardbot"): string[] {
  const groups: { agents: string[]; disallow: string[]; allow: string[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], disallow: [], allow: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "disallow" && val) cur.disallow.push(val);
    if (key === "allow" && val) cur.allow.push(val);
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return use.flatMap((g) => g.disallow);
}

/** True when robots.txt lets us read this site: neither its pages nor the feed are disallowed. */
export function robotsAllows(disallow: string[], b: WdBoard): boolean {
  const paths = [`/${b.site}/`, `/wday/cxs/${b.tenant}/${b.site}/jobs`];
  return !disallow.some((d) => d === "/" || paths.some((p) => p.toLowerCase().startsWith(d.replace(/\*$/, "").toLowerCase())));
}

async function checkRobots(b: WdBoard): Promise<void> {
  const host = workdayHost(b);
  let p = robotsCache.get(host);
  if (!p) {
    p = slot(async () => {
      try {
        const res = await wdHttp(`${host}/robots.txt`, { headers: { "user-agent": UA }, timeoutMs: 15_000 });
        return res.ok ? parseRobots(await res.text()) : [];
      } catch {
        return [];
      }
    });
    robotsCache.set(host, p);
  }
  if (!robotsAllows(await p, b)) throw new AtsError(`robots.txt disallows ${b.site} on ${new URL(host).host}`, 403);
}

// ---------------------------------------------------------------------------
// Feed

export interface WdListItem {
  title: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
  timeType?: string;
}
interface WdFacetValue {
  descriptor?: string;
  id?: string;
  count?: number;
  facetParameter?: string;
  values?: WdFacetValue[];
}
interface WdFacet {
  facetParameter: string;
  descriptor?: string;
  values?: WdFacetValue[];
}
interface WdListPage {
  total?: number;
  jobPostings?: WdListItem[];
  facets?: WdFacet[];
}
export interface WdDetail {
  jobPostingInfo?: {
    id?: string;
    title?: string;
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    startDate?: string;
    timeType?: string;
    remoteType?: string;
    jobReqId?: string;
    externalUrl?: string;
    country?: { descriptor?: string; alpha2Code?: string };
    jobRequisitionLocation?: { descriptor?: string; country?: { descriptor?: string; alpha2Code?: string } };
  };
  hiringOrganization?: { name?: string; url?: string };
}

const US_NAME = /^(united states( of america)?|usa|u\.s\.a?\.?|us)$/i;
// City names shared with other countries ("San Jose, Costa Rica", "Cambridge, United Kingdom").
const NON_US = /\b(india|china|canada|(?<!new )mexico|costa rica|brazil|argentina|colombia|chile|peru|united kingdom|uk|(?<!new )england|scotland|ireland|germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|poland|czech\w*|romania|hungary|sweden|norway|denmark|finland|israel|united arab emirates|uae|saudi arabia|egypt|south africa|nigeria|kenya|japan|korea|taiwan|singapore|malaysia|philippines|vietnam|thailand|indonesia|australia|new zealand|hong kong)\b/i;

/** A location filter value that names a US place: "Austin, Texas, US", "Albany, NY", "Arizona, United States of America (Virtual)". */
export const isUsFacetValue = (d: string) => isUsLocation(d) && !NON_US.test(d);

/**
 * The facet filter for US jobs. Sites name it differently: a country list
 * (locationHierarchy1 / Location_Country: "United States"), or only cities
 * (locations: "US, Texas, Austin"). Null when the site has no location filter.
 */
export function usFacet(facets: WdFacet[] | undefined): Record<string, string[]> | null {
  const flat: { param: string; v: WdFacetValue }[] = [];
  const walk = (vals: WdFacetValue[] | undefined, param: string) => {
    for (const v of vals ?? []) {
      if (v.values) walk(v.values, v.facetParameter ?? param);
      else if (v.id) flat.push({ param, v });
    }
  };
  for (const f of facets ?? []) walk(f.values, f.facetParameter);
  const country = flat.find((x) => US_NAME.test(x.v.descriptor?.trim() ?? ""));
  if (country) return { [country.param]: [country.v.id!] };
  // City lists: keep every US value of the location facet, if some values aren't US.
  const byParam = new Map<string, WdFacetValue[]>();
  for (const x of flat) if (/locat|country|region/i.test(x.param)) byParam.set(x.param, [...(byParam.get(x.param) ?? []), x.v]);
  for (const [param, vals] of byParam) {
    const us = vals.filter((v) => isUsFacetValue(v.descriptor ?? ""));
    if (us.length && us.length < vals.length) return { [param]: us.map((v) => v.id!) };
  }
  return null;
}

/** "/job/US-CA-Santa-Clara/Senior-Engineer_JR123" -> "JR123" (the requisition id; "-1" suffixes kept). */
export function workdayJobId(externalPath: string): string {
  const last = externalPath.split("/").filter(Boolean).pop() ?? externalPath;
  const i = last.lastIndexOf("_");
  return i >= 0 && i < last.length - 1 ? last.slice(i + 1) : last;
}

/** Every posting in the (US-filtered) list. */
export async function listWorkday(board: string, usOnly = US_ONLY, stopAt = Infinity): Promise<{ items: WdListItem[]; usFiltered: boolean; truncated: boolean }> {
  const b = parseWorkdayBoard(board);
  if (!b) throw new AtsError(`bad Workday board "${board}"`, 404);
  await checkRobots(b);
  const url = `${cxs(b)}/jobs`;
  const first = (await wdFetch(url, { method: "POST", body: { appliedFacets: {}, limit: PAGE, offset: 0, searchText: "" } })) as WdListPage;
  const facets = usOnly ? usFacet(first.facets) : null;
  let page = first;
  let applied: Record<string, string[]> = {};
  if (facets) {
    try {
      page = (await wdFetch(url, { method: "POST", body: { appliedFacets: facets, limit: PAGE, offset: 0, searchText: "" }, tries: 1 })) as WdListPage;
      applied = facets;
    } catch (e) {
      // Some sites refuse a filter with hundreds of city values (RTX: 392 values, HTTP 500): read everything instead.
      if (!(e instanceof AtsError) || e.status === 429) throw e;
    }
  }
  // total is only sent with the first page, and some sites cap it at 2000 however many there
  // are: past that, keep paging until a short page.
  const total = page.total ?? 0;
  const items = [...(page.jobPostings ?? [])];
  let offset = PAGE;
  let lastFull = (page.jobPostings ?? []).length === PAGE;
  let outOfTime = false;
  for (; lastFull && offset < MAX_LIST && (offset < total || total >= 2000); offset += PAGE) {
    // Out of time: stop paging. The list counts as cut short, so jobs we hold stay open.
    if (Date.now() > stopAt) {
      outOfTime = true;
      break;
    }
    const p = (await wdFetch(url, { method: "POST", body: { appliedFacets: applied, limit: PAGE, offset, searchText: "" } })) as WdListPage;
    const got = p.jobPostings ?? [];
    items.push(...got);
    lastFull = got.length === PAGE;
  }
  const truncated = outOfTime || (lastFull && offset >= MAX_LIST);
  // Some sites list entries without a path or title (Capital One): nothing to link to, skip them.
  const valid = items.filter((j) => typeof j?.externalPath === "string" && j.externalPath.length > 1 && typeof j.title === "string" && j.title.trim());
  return { items: valid, usFiltered: Object.keys(applied).length > 0, truncated };
}

const MULTI = /^\d+\s+locations?$/i;

/** Postings from the list alone (no descriptions): enough to count tech jobs when verifying a board. */
export async function listWorkdayPostings(board: string): Promise<Posting[]> {
  const b = parseWorkdayBoard(board)!;
  const { items, usFiltered } = await listWorkday(board);
  return items.map((j) => listPosting(j, b, usFiltered));
}

function listPosting(j: WdListItem, b: WdBoard, usFiltered: boolean): Posting {
  const loc = j.locationsText?.trim() ?? "";
  // "3 Locations" says nothing; when the list was filtered to the US, it's a US job.
  const locations = MULTI.test(loc) || !loc ? (usFiltered ? ["United States"] : []) : [loc];
  const url = `${workdaySiteUrl(b)}${j.externalPath}`;
  return {
    atsJobId: workdayJobId(j.externalPath),
    title: j.title.trim(),
    html: "",
    locations,
    department: null,
    workplace: null,
    postedAt: postedOnDate(j.postedOn),
    applyUrl: `${url}/apply`,
    postingUrl: url,
    pay: null,
    employmentType: j.timeType ?? null,
  };
}

/** "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago". */
export function postedOnDate(s: string | undefined, now = new Date()): Date | null {
  if (!s) return null;
  const day = 86_400_000;
  if (/today/i.test(s)) return now;
  if (/yesterday/i.test(s)) return new Date(now.getTime() - day);
  const m = /(\d+)\+?\s+days?\s+ago/i.exec(s);
  return m ? new Date(now.getTime() - Number(m[1]) * day) : null;
}

/** Could this list item be a US tech job? Only those get their description fetched. */
function worthFetching(j: WdListItem, usFiltered: boolean, usOnly: boolean): boolean {
  if (!classifyFamily(j.title, null)) return false;
  if (!usOnly || usFiltered) return true;
  const loc = j.locationsText ?? "";
  // "2 Locations": can't tell from the list; the description has them all.
  return !loc || MULTI.test(loc) || isUsLocation(loc) || /^\/job\/(US|United-States|USA)\b/i.test(j.externalPath);
}

export async function fetchWorkday(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const b = parseWorkdayBoard(board);
  if (!b) throw new AtsError(`bad Workday board "${board}"`, 404);
  const usOnly = US_ONLY;
  const stopAt = ctx.stopAt ?? Infinity;
  const { items, usFiltered, truncated } = await listWorkday(board, usOnly, stopAt);
  const known = ctx.known ?? new Set<string>();
  const seen = new Set<string>();
  const keep: WdListItem[] = [];
  for (const j of items) {
    const id = workdayJobId(j.externalPath);
    if (seen.has(id)) continue;
    seen.add(id);
    if (worthFetching(j, usFiltered, usOnly)) keep.push(j);
  }
  const out: Posting[] = [];
  // Jobs we already hold stay as they are: no need to read their description again.
  const fresh = keep.filter((j) => !known.has(workdayJobId(j.externalPath)));
  for (const j of keep) if (known.has(workdayJobId(j.externalPath))) out.push({ ...listPosting(j, b, usFiltered), unchanged: true });
  // A list too long to read in full: jobs we hold but didn't see may still be open, so keep them.
  if (truncated) {
    const listed = new Set(out.map((p) => p.atsJobId));
    for (const id of known) if (!listed.has(id)) out.push({ ...UNSEEN, atsJobId: id, unchanged: true });
  }
  const todo = fresh.slice(0, MAX_DETAILS);
  // In small batches, so a reader that runs out of time (ctx.stopAt) stops between batches.
  // Jobs not read are simply not stored yet: the next run reads them.
  for (let i = 0; i < todo.length && Date.now() <= stopAt; i += CONCURRENCY * 2) {
    await Promise.all(
      todo.slice(i, i + CONCURRENCY * 2).map(async (j) => {
        try {
          const d = (await wdFetch(`${cxs(b)}${j.externalPath}`)) as WdDetail;
          out.push(mapWorkday(d, j, b));
        } catch {
          // Skipped this run (not closed: it was never stored); tried again next run.
        }
      }),
    );
  }
  // Everything the list had (tech or not), for the collector's tech-share check.
  return Object.assign(out, { feedSize: items.length });
}

const UNSEEN: Posting = { atsJobId: "", title: "", html: "", locations: [], department: null, workplace: null, postedAt: null, applyUrl: "", postingUrl: "", pay: null, employmentType: null };

const REMOTE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", "on-site": "Onsite", onsite: "Onsite", "in office": "Onsite", flexible: "Hybrid" };

export function mapWorkday(d: WdDetail, j: WdListItem, b: WdBoard): Posting {
  const info = d.jobPostingInfo ?? {};
  const url = info.externalUrl || `${workdaySiteUrl(b)}${j.externalPath}`;
  const country = info.jobRequisitionLocation?.country?.alpha2Code ?? info.country?.alpha2Code ?? (/united states/i.test(info.country?.descriptor ?? "") ? "US" : null);
  const raw = [info.location, ...(info.additionalLocations ?? [])].filter((x): x is string => !!x?.trim());
  // "Boise, ID - Main Site" reads as US already; "Main Campus" doesn't, so the country is added.
  const locations = raw.map((l, i) => (i === 0 && country === "US" && !isUsLocation(l) ? `${l}, USA` : l));
  const remote = info.remoteType ? REMOTE[info.remoteType.trim().toLowerCase()] ?? null : null;
  return {
    atsJobId: workdayJobId(j.externalPath),
    title: (info.title ?? j.title).trim(),
    html: info.jobDescription ?? "",
    locations,
    department: null,
    workplace: remote,
    postedAt: toDate(info.startDate) ?? postedOnDate(j.postedOn),
    applyUrl: `${url}/apply`,
    postingUrl: url,
    pay: null,
    employmentType: info.timeType ?? j.timeType ?? null,
  };
}
