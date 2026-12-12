// Amazon's own job site (amazon.jobs). Not an ATS we can discover: Amazon is one seeded
// company with board "amazon".
//
// The search page's data comes from a public JSON endpoint that the site itself uses:
//   GET https://www.amazon.jobs/en/search.json?normalized_country_code[]=USA&category[]={c}
//       &result_limit=100&offset=N&sort=recent
// Each list item already has the full description, qualifications, locations and posted
// date, so there is no per-job request. robots.txt (checked on every run) only shuts out
// /internal pages.
//
// Being polite: only software-ish job categories are read (not the whole company), one
// request at a time, AMAZON_GAP_MS apart, at most AMAZON_MAX_JOBS jobs per run.
import type { WorkSetting } from "../../types";
import { pickBand, type PayBand } from "../pay";
import { robotsAllowsPath, robotsRulesFor } from "./robots";
import { AtsError, UA, toDate, type Posting } from "./types";

const ORIGIN = "https://www.amazon.jobs";
const PAGE = 100;
const MAX_JOBS = Number(process.env.AMAZON_MAX_JOBS ?? 5000);
const GAP_MS = Number(process.env.AMAZON_GAP_MS ?? 1000);
/** Job categories (amazon.jobs/en/job_categories/...) that hold software roles; the classifier still judges each title. */
export const AMAZON_CATEGORIES = (process.env.AMAZON_CATEGORIES ?? "software-development,machine-learning-science,data-science,systems-quality-security-engineering,solutions-architect")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface AmazonJob {
  id: string;
  id_icims?: string | null;
  title: string;
  description?: string | null;
  basic_qualifications?: string | null;
  preferred_qualifications?: string | null;
  job_category?: string | null;
  job_path?: string | null;
  url_next_step?: string | null;
  posted_date?: string | null;
  job_schedule_type?: string | null;
  country_code?: string | null;
  city?: string | null;
  state?: string | null;
  normalized_location?: string | null;
  /** Each entry is a JSON string. */
  locations?: string[] | null;
}

interface AmazonLoc {
  city?: string;
  region?: string;
  normalizedCountryCode?: string;
  countryIso3a?: string;
  normalizedLocation?: string;
  type?: string;
}

async function getPage(category: string, offset: number): Promise<{ hits: number; jobs: AmazonJob[] }> {
  const url = `${ORIGIN}/en/search.json?normalized_country_code%5B%5D=USA&category%5B%5D=${encodeURIComponent(category)}&result_limit=${PAGE}&offset=${offset}&sort=recent`;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
    } catch (e) {
      if (attempt < 2) {
        await sleep(5_000 * (attempt + 1));
        continue;
      }
      throw new AtsError(`fetch failed: ${(e as Error).message}`, null);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await sleep(15_000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new AtsError(`HTTP ${res.status} from www.amazon.jobs`, res.status);
    const body = (await res.json()) as { hits?: number; jobs?: AmazonJob[]; error?: unknown };
    return { hits: Number(body.hits ?? 0), jobs: body.jobs ?? [] };
  }
}

/** Every US job in the software-ish categories (deduplicated across categories). */
export async function listAmazon(categories = AMAZON_CATEGORIES): Promise<AmazonJob[]> {
  if (!robotsAllowsPath(await robotsRulesFor(ORIGIN), "/en/search.json")) throw new AtsError("robots.txt disallows www.amazon.jobs/en/search.json", 403);
  const seen = new Map<string, AmazonJob>();
  for (const category of categories) {
    for (let offset = 0; seen.size < MAX_JOBS; offset += PAGE) {
      const { hits, jobs } = await getPage(category, offset);
      for (const j of jobs) if (j?.id && !seen.has(j.id)) seen.set(j.id, j);
      await sleep(GAP_MS);
      if (jobs.length < PAGE || offset + PAGE >= hits) break;
    }
  }
  return [...seen.values()];
}

export async function fetchAmazon(): Promise<Posting[]> {
  return (await listAmazon()).map(mapAmazon);
}

function parseLoc(raw: string): AmazonLoc | null {
  try {
    return JSON.parse(raw) as AmazonLoc;
  } catch {
    return null;
  }
}

export function amazonLocations(j: AmazonJob): { locations: string[]; remote: boolean } {
  const locs = (j.locations ?? []).map(parseLoc).filter((l): l is AmazonLoc => !!l);
  let remote = false;
  const out: string[] = [];
  for (const l of locs) {
    if (/virtual|remote/i.test(l.type ?? "")) remote = true;
    const us = (l.normalizedCountryCode ?? l.countryIso3a) === "USA";
    const s = l.city && l.region ? `${l.city}, ${l.region}, ${us ? "USA" : (l.normalizedCountryCode ?? "")}`.replace(/, $/, "") : l.normalizedLocation ?? "";
    if (s && !out.includes(s)) out.push(s);
  }
  if (!out.length) {
    const s = j.city && j.state && j.country_code === "USA" ? `${j.city}, ${j.state}, USA` : j.normalized_location ?? "";
    if (s) out.push(s);
  }
  return { locations: out, remote };
}

// "USA, CA, East Palo Alto - 193,300.00 - 261,500.00 USD annually" (one line per location).
const PAY_LINE = /(USA,[^<\n]*?)\s+-\s+(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s+-\s+(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s+USD annually/g;

/** Amazon lists a yearly base band per US location; pick the one(s) for this job's locations. */
export function amazonPay(text: string, locations: string[]): [number, number] | null {
  const bands: PayBand[] = [];
  for (const m of text.matchAll(PAY_LINE)) {
    const lo = Number(m[2].replace(/,/g, "")) / 1000;
    const hi = Number(m[3].replace(/,/g, "")) / 1000;
    if (lo >= 20 && hi >= lo && hi <= 2000) bands.push({ lo, hi, label: m[1], before: "base" });
  }
  return pickBand(bands, locations);
}

export function mapAmazon(j: AmazonJob): Posting {
  const { locations, remote } = amazonLocations(j);
  const html = [
    j.description ?? "",
    j.basic_qualifications ? `<h3>Basic qualifications</h3>${j.basic_qualifications}` : "",
    j.preferred_qualifications ? `<h3>Preferred qualifications</h3>${j.preferred_qualifications}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const postingUrl = j.job_path ? `${ORIGIN}${j.job_path}` : `${ORIGIN}/en/jobs/${j.id_icims ?? j.id}`;
  const workplace: WorkSetting | null = remote ? "Remote" : null;
  return {
    atsJobId: String(j.id_icims || j.id),
    title: j.title.trim(),
    html,
    locations,
    department: j.job_category ?? null,
    workplace,
    postedAt: toDate(j.posted_date),
    applyUrl: j.url_next_step || postingUrl,
    postingUrl,
    // Not hourly roles: those say "USD hourly" and are skipped here, read (or not) by the normalizer.
    pay: amazonPay(`${j.description ?? ""}\n${j.preferred_qualifications ?? ""}`, locations),
    employmentType: j.job_schedule_type ?? null,
  };
}
