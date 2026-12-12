// Eightfold career sites ("PCSX"): {tenant}.eightfold.ai/careers, or the employer's own
// domain in front of Eightfold (Microsoft: apply.careers.microsoft.com).
// Our board name is "{host}|{domain}", e.g. "apply.careers.microsoft.com|microsoft.com" or
// "acme.eightfold.ai|acme.com": every API call needs the employer's domain.
//
// The careers page reads two public JSON endpoints, and robots.txt on these sites
// explicitly allows them ("Disallow: /" then "Allow: /careers", "Allow: /api/pcsx"):
//   GET /api/pcsx/search?domain={d}&query=&location=United%20States&start=N&sort_by=timestamp
//       10 positions per page: id, title, locations, posted time, department (no description)
//   GET /api/pcsx/position_details?position_id={id}&domain={d}&hl=en
//       one position with its description
//
// Being polite (same pattern as Workday and iCIMS):
// - robots.txt is read once per host; a host that doesn't allow /api/pcsx is never read.
// - one shared queue: one request at a time, EIGHTFOLD_GAP_MS (2 s) apart; a 429 waits
//   Retry-After or 15 s, 30 s, 60 s. (Dec 2026: Microsoft's front door answers 429 to about
//   half of the requests from GitHub Actions even 8 s apart, other Eightfold sites never did.)
// - for big employers only their software job families are listed (EIGHTFOLD_FILTERS).
// - list pages are filtered to US + software titles before any description is read;
//   descriptions are read only for jobs we don't hold yet (ctx.known), at most
//   EIGHTFOLD_MAX_DETAILS (100) per company per run (the rest come on the next run).
// - 429/5xx answers are retried with growing pauses.
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { robotsAllowsPath, robotsRulesFor } from "./robots";
import { AtsError, UA, type FetchContext, type Posting } from "./types";

const PAGE = 10;
const MAX_LIST = Number(process.env.EIGHTFOLD_MAX_LIST ?? 3000);
const MAX_DETAILS = Number(process.env.EIGHTFOLD_MAX_DETAILS ?? 100);
const CONCURRENCY = Number(process.env.EIGHTFOLD_CONCURRENCY ?? 1);
const GAP_MS = Number(process.env.EIGHTFOLD_GAP_MS ?? 2000);
const retryBaseMs = () => Number(process.env.EIGHTFOLD_RETRY_BASE_MS ?? 15_000);
const TRIES = 4;

/**
 * Big employers list thousands of non-software jobs. Where the site has a job-family filter,
 * we read only those families (one list per filter; the classifier still judges each title).
 * Checked Dec 2026 on the live sites.
 */
export const EIGHTFOLD_FILTERS: Record<string, string[]> = {
  "microsoft.com": ["filter_profession=software engineering", "filter_profession=research, applied, & data sciences", "filter_profession=security engineering"],
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export interface EfBoard {
  host: string;
  domain: string;
}

export function parseEightfoldBoard(board: string): EfBoard | null {
  const [host, domain] = board.toLowerCase().split("|");
  if (!host || !domain || !HOST.test(host) || !HOST.test(domain)) return null;
  return { host, domain };
}

// ---------------------------------------------------------------------------
// One shared, slow queue for every Eightfold request in this process.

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

async function efJson(url: string): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await slot(async () => {
      try {
        return await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
      } catch (e) {
        return e as Error;
      }
    });
    if (res instanceof Error) {
      if (attempt < TRIES - 1) {
        await sleep(retryBaseMs() * (attempt + 1));
        continue;
      }
      throw new AtsError(`fetch failed: ${res.message}`, null);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < TRIES - 1) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(after > 0 && after < 600 ? after * 1000 : retryBaseMs() * 2 ** attempt);
      continue;
    }
    if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${new URL(url).host}`, res.status);
    try {
      return await res.json();
    } catch {
      throw new AtsError("response was not JSON", res.status);
    }
  }
}

async function checkRobots(b: EfBoard): Promise<void> {
  const rules = await robotsRulesFor(`https://${b.host}`);
  const ok = robotsAllowsPath(rules, `/api/pcsx/search?domain=${b.domain}`) && robotsAllowsPath(rules, `/api/pcsx/position_details?position_id=1`);
  if (!ok) throw new AtsError(`robots.txt disallows the job API on ${b.host}`, 403);
}

// ---------------------------------------------------------------------------
// List

export interface EfPosition {
  id: number | string;
  name: string;
  locations?: string[];
  standardizedLocations?: string[];
  postedTs?: number | null;
  creationTs?: number | null;
  department?: string | null;
  workLocationOption?: string | null;
  positionUrl?: string | null;
}

export interface EfDetail extends EfPosition {
  jobDescription?: string | null;
  publicUrl?: string | null;
  efcustomTextWorkSite?: string[] | null;
  efcustomTextEmploymentType?: string[] | null;
}

interface EfSearch {
  data?: { positions?: EfPosition[]; count?: number };
  message?: string;
}

/** "Redmond, WA, US" / "MD,US" / "US" -> a location our normalizer reads as US. */
export function efLocation(s: string): string {
  const parts = s.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && parts[0] === "US") return "United States";
  if (parts[parts.length - 1] === "US") parts[parts.length - 1] = "USA";
  return parts.join(", ");
}

const isUs = (p: EfPosition) =>
  (p.standardizedLocations ?? []).some((l) => /(^|,\s*)US$/.test(l.trim())) || (p.locations ?? []).some((l) => /united states/i.test(l));

export async function listEightfold(board: string, usOnly = US_ONLY): Promise<{ items: EfPosition[]; count: number; truncated: boolean }> {
  const b = parseEightfoldBoard(board);
  if (!b) throw new AtsError(`bad Eightfold board "${board}"`, 404);
  await checkRobots(b);
  const loc = usOnly ? "United%20States" : "";
  const filters = EIGHTFOLD_FILTERS[b.domain] ?? [""];
  const items: EfPosition[] = [];
  let count = 0;
  let truncated = false;
  for (const f of filters) {
    const extra = f ? `&${f.split("=").map(encodeURIComponent).join("=")}` : "";
    let start = 0;
    let n = 0;
    for (; items.length < MAX_LIST; start += PAGE) {
      const r = (await efJson(`https://${b.host}/api/pcsx/search?domain=${encodeURIComponent(b.domain)}&query=&location=${loc}&start=${start}&sort_by=timestamp${extra}`)) as EfSearch;
      if (!r.data) throw new AtsError(r.message || "no data in Eightfold answer", 404);
      n = Number(r.data.count ?? 0);
      const page = r.data.positions ?? [];
      items.push(...page);
      if (page.length < PAGE || start + PAGE >= n) break;
    }
    count += n;
    if (start + PAGE < n || (items.length >= MAX_LIST && !n)) truncated = true;
  }
  // Eightfold adds remote jobs from anywhere to a location search: keep the US ones.
  const seen = new Set<string>();
  const out = items.filter((p) => {
    const id = String(p.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return !usOnly || isUs(p);
  });
  return { items: out, count, truncated };
}

const WORK: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", onsite: "Onsite", "on-site": "Onsite" };

function workplace(d: EfDetail): WorkSetting | null {
  const site = (d.efcustomTextWorkSite ?? []).join(" ").toLowerCase();
  if (/remote|0 days/.test(site)) return "Remote";
  if (/\b[1-4] days?\b/.test(site)) return "Hybrid";
  if (/on-?site/.test(site)) return "Onsite";
  return d.workLocationOption ? WORK[d.workLocationOption.toLowerCase()] ?? null : null;
}

export function mapEightfold(d: EfDetail, b: EfBoard): Posting {
  const url = d.publicUrl || `https://${b.host}${d.positionUrl || `/careers/job/${d.id}`}`;
  const std = d.standardizedLocations?.length ? d.standardizedLocations : d.locations ?? [];
  const locations = [...new Set(std.map(efLocation))];
  const ts = d.postedTs ?? d.creationTs ?? null;
  return {
    atsJobId: String(d.id),
    title: d.name.trim(),
    html: d.jobDescription ?? "",
    locations,
    department: d.department ?? null,
    workplace: workplace(d),
    postedAt: ts ? new Date(ts * 1000) : null,
    applyUrl: url,
    postingUrl: url,
    pay: null,
    employmentType: d.efcustomTextEmploymentType?.[0] ?? null,
  };
}

/** The list alone (no descriptions): for the verifier. */
export async function listEightfoldPostings(board: string): Promise<Posting[]> {
  const b = parseEightfoldBoard(board)!;
  const { items, count } = await listEightfold(board);
  return Object.assign(
    items.map((p) => mapEightfold(p, b)),
    { feedSize: Math.max(count, items.length) },
  );
}

export async function fetchEightfold(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const b = parseEightfoldBoard(board);
  if (!b) throw new AtsError(`bad Eightfold board "${board}"`, 404);
  const { items, count, truncated } = await listEightfold(board);
  const known = ctx.known ?? new Set<string>();
  const keep = items.filter((p) => classifyFamily(p.name, p.department ?? null));
  const out: Posting[] = [];
  for (const p of keep) if (known.has(String(p.id))) out.push({ ...mapEightfold(p, b), unchanged: true });
  // A list too long to read in full: jobs we hold but didn't see may still be open, so keep them.
  if (truncated) {
    const listed = new Set(items.map((p) => String(p.id)));
    for (const id of known) if (!listed.has(id)) out.push({ ...UNSEEN, atsJobId: id, unchanged: true });
  }
  const todo = keep.filter((p) => !known.has(String(p.id))).slice(0, MAX_DETAILS);
  await Promise.all(
    todo.map(async (p) => {
      try {
        const r = (await efJson(`https://${b.host}/api/pcsx/position_details?position_id=${encodeURIComponent(String(p.id))}&domain=${encodeURIComponent(b.domain)}&hl=en`)) as { data?: EfDetail };
        if (r.data?.name) out.push(mapEightfold({ ...p, ...r.data }, b));
      } catch {
        // Skipped this run (never stored, so not closed); tried again next run.
      }
    }),
  );
  // Everything the list had (tech or not), for the collector's tech-share check.
  return Object.assign(out, { feedSize: Math.max(count, items.length) });
}

const UNSEEN: Posting = { atsJobId: "", title: "", html: "", locations: [], department: null, workplace: null, postedAt: null, applyUrl: "", postingUrl: "", pay: null, employmentType: null };

/** "acme.com" -> "Acme" (the verifier's name for a discovered board). */
export function eightfoldName(board: string): string | null {
  const b = parseEightfoldBoard(board);
  if (!b) return null;
  const stem = b.domain.split(".").slice(-2)[0] ?? "";
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : null;
}
