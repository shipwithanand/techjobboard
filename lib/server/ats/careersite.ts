// Company career sites on their own web address that mark each job page with schema.org
// JobPosting data (the markup Google's job search reads). This reaches employers whose hiring
// system we have no reader for (SuccessFactors, Taleo, custom-domain iCIMS, home-made sites).
// Our board name is the site's host, e.g. "careers.acme.com".
//
// Finding the jobs: the site's sitemaps (the robots.txt "Sitemap:" lines, else /sitemap.xml),
// keeping pages on that host whose path looks like one job ("/jobs/senior-software-engineer-123").
// Reading a job: the JobPosting JSON-LD on its page.
//
// Only sites whose job addresses carry the job title are read: the title in the address is how
// we pick the software jobs before opening any page. A site whose job pages are bare numbers
// ("/jobs/12345") would need every page opened, so it is judged "few jobs" and left alone.
//
// Being polite: robots.txt is checked for every page; one request at a time per site, 1 s
// apart; at most CAREERSITE_SAMPLE pages to judge a new site and CAREERSITE_MAX_DETAILS new job
// pages per site per collector run; jobs we already hold are not re-read while their page is
// still in the sitemap.
import { gunzipSync } from "node:zlib";
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { decodeEntities } from "../text";
import { politeQueue } from "./queue";
import { parseRobotsRules, robotsAllowsPath, type RobotsRule } from "./robots";
import { AtsError, toDate, UA, type FetchContext, type Posting } from "./types";

const HOST = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?)+$/;
const MAX_SITEMAPS = Number(process.env.CAREERSITE_MAX_SITEMAPS ?? 8);
const MAX_URLS = Number(process.env.CAREERSITE_MAX_URLS ?? 20_000);
const SAMPLE = Number(process.env.CAREERSITE_SAMPLE ?? 20);
const MAX_DETAILS = Number(process.env.CAREERSITE_MAX_DETAILS ?? 40);
const GAP_MS = Number(process.env.CAREERSITE_GAP_MS ?? 1000);

/**
 * Hosts that are not one employer's career site: job boards and aggregators (they list many
 * employers' jobs), and hiring systems we read through their own API already.
 */
const NOT_EMPLOYER_SITE =
  /(^|\.)(indeed|linkedin|glassdoor|ziprecruiter|monster|careerbuilder|simplyhired|dice|builtin|builtinnyc|builtinsf|wellfound|angel|jooble|talent|adzuna|neuvoo|jobrapido|jobgether|jobright|lensa|snagajob|getwork|jobcase|joblist|jobisjob|careerjet|recruit\.net|usajobs|governmentjobs|higheredjobs|clearancejobs|hired|otta|welcometothejungle|remoteok|weworkremotely|remote|flexjobs|workingnomads|himalayas|jobspresso|startup\.jobs|ycombinator|workatastartup|levels|teamblind|handshake|idealist|craigslist|upwork|fiverr|freelancer|toptal|turing|crossover|greenhouse|lever|ashbyhq|myworkdayjobs|myworkdaysite|workday|workable|smartrecruiters|gem|rippling|recruitee|icims|eightfold|oraclecloud|jobvite|bamboohr|amazon\.jobs|breezy|jazzhr|applytojob|paylocity|ultipro|adp|dayforcehcm|paycomonline|taleo|successfactors|avature|teamtailor|personio|pinpointhq|workforcenow)\.[a-z.]+$/i;

/** Path words that mark job pages; the job itself is the segment after them. */
const JOB_WORD = /^(jobs?|careers?|positions?|openings?|vacanc(y|ies)|opportunit(y|ies)|requisitions?|roles?|job-?details?|job-?posting|postings?|join-?us|work-?with-?us|open-?roles?)$/i;
/** Segments after the job word that are lists, not one job. */
const LIST_SEG = /^(search|results|all|list|category|categories|department|departments|team|teams|location|locations|page|filter|tag|tags|apply|benefits|culture|students?|university|internships?|faq|life|about|why-.*|our-.*|en|en-us|us)$/i;

export function checkHost(board: string): string {
  const b = board.toLowerCase().trim();
  if (!HOST.test(b) || NOT_EMPLOYER_SITE.test(b)) throw new AtsError(`not an employer career site: ${board}`, 404);
  return b;
}

/** "senior-software-engineer-R12345" -> "senior software engineer"; null when the path has no title words. */
export function titleFromPath(path: string): string | null {
  const segs = path.split("/").filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  // The longest wordy segment after the job word (some sites put the id last: /jobs/title/12345).
  const i = segs.findIndex((s) => JOB_WORD.test(s));
  const rest = (i >= 0 ? segs.slice(i + 1) : segs.slice(-1)).map((s) => s.replace(/\.(html?|aspx?|php)$/i, ""));
  let best: string | null = null;
  for (const s of rest) {
    const words = s
      .split(/[-_+\s.]+/)
      .filter((w) => w && !/\d/.test(w) && !/^[a-f0-9]{8,}$/i.test(w))
      .filter((w) => !/^(jr|job|req|id|en|us)$/i.test(w));
    const t = words.join(" ").trim();
    if (words.length >= 2 && t.length >= 6 && (!best || t.length > best.length)) best = t;
  }
  return best;
}

/** Is this URL one job's page on this site? */
export function isJobPage(u: URL, host: string): boolean {
  const h = u.hostname.toLowerCase();
  if (h !== host && h !== `www.${host}` && `www.${h}` !== host) return false;
  const segs = u.pathname.split("/").filter(Boolean);
  const i = segs.findIndex((s) => JOB_WORD.test(s));
  if (i < 0 || i === segs.length - 1) return false;
  // "/jobs/team/engineering", "/jobs/location/austin": lists, not jobs.
  return !LIST_SEG.test(segs[i + 1]);
}

// One queue per site: one request at a time, GAP_MS apart. Different sites run side by side.
const queues = new Map<string, ReturnType<typeof politeQueue>>();
const queueFor = (host: string) => {
  let q = queues.get(host);
  if (!q) queues.set(host, (q = politeQueue({ concurrency: 1, gapMs: GAP_MS, retryBaseMs: 10_000, tries: 2 })));
  return q;
};

interface Site {
  origin: string;
  host: string;
  rules: RobotsRule[];
  sitemaps: string[];
}

async function getText(host: string, url: string, accept = "text/html,application/xhtml+xml"): Promise<string> {
  return (await queueFor(host).get(url, true, accept)) as string;
}

/** A sitemap's text; .gz sitemaps are unzipped. */
async function getSitemap(host: string, url: string): Promise<string> {
  if (!/\.gz($|\?)/i.test(url)) return getText(host, url, "application/xml,text/xml,*/*");
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${host}`, res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  return (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
}

async function openSite(host: string): Promise<Site> {
  const origin = `https://${host}`;
  let robots = "";
  try {
    robots = await getText(host, `${origin}/robots.txt`, "text/plain");
  } catch (e) {
    // No robots.txt = no rules. A site that doesn't answer at all is reported as such.
    if (e instanceof AtsError && e.status === null) throw e;
  }
  const rules = parseRobotsRules(robots);
  const sitemaps = [...robots.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  return { origin, host, rules, sitemaps: sitemaps.length ? sitemaps : [`${origin}/sitemap.xml`] };
}

export const parseLocs = (xml: string, tag: "sitemap" | "url") =>
  [...xml.matchAll(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "gi"))].map((m) => ({
    loc: decodeEntities(/<loc>\s*([\s\S]*?)\s*<\/loc>/i.exec(m[0])?.[1] ?? "").trim(),
    lastmod: /<lastmod>\s*([\s\S]*?)\s*<\/lastmod>/i.exec(m[0])?.[1] ?? null,
  }));

/** Job page URLs from the site's sitemaps, newest first when the sitemap says. */
export async function jobPages(site: Site): Promise<URL[]> {
  const todo = [...site.sitemaps];
  const seenMaps = new Set<string>();
  const found = new Map<string, { u: URL; at: number }>();
  let read = 0;
  while (todo.length && read < MAX_SITEMAPS && found.size < MAX_URLS) {
    // Job-named sitemaps first ("sitemap-jobs.xml").
    todo.sort((a, b) => Number(/job|career|position|opening|vacanc/i.test(b)) - Number(/job|career|position|opening|vacanc/i.test(a)));
    const url = todo.shift()!;
    if (seenMaps.has(url)) continue;
    seenMaps.add(url);
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      continue;
    }
    // Sitemaps on other hosts (a CDN) are read only if they belong to the same site.
    if (u.hostname.toLowerCase().replace(/^www\./, "") !== site.host.replace(/^www\./, "")) continue;
    if (!robotsAllowsPath(site.rules, u.pathname + u.search)) continue;
    read++;
    let xml: string;
    try {
      xml = await getSitemap(site.host, url);
    } catch (e) {
      if (read === 1 && todo.length === 0) throw e;
      continue;
    }
    for (const s of parseLocs(xml, "sitemap")) if (s.loc) todo.push(s.loc);
    for (const p of parseLocs(xml, "url")) {
      let pu: URL;
      try {
        pu = new URL(p.loc);
      } catch {
        continue;
      }
      if (!isJobPage(pu, site.host)) continue;
      const key = pu.pathname.replace(/\/$/, "") + pu.search;
      if (!found.has(key)) found.set(key, { u: pu, at: toDate(p.lastmod)?.getTime() ?? 0 });
      if (found.size >= MAX_URLS) break;
    }
  }
  if (!read) throw new AtsError(`robots.txt disallows the sitemaps on ${site.host}`, 403);
  return [...found.values()].sort((a, b) => b.at - a.at).map((x) => x.u);
}

// ---------------------------------------------------------------------------
// JobPosting JSON-LD

type Addr = { addressLocality?: string; addressRegion?: string; addressCountry?: string | { name?: string } };
export interface LdJob {
  "@type"?: string | string[];
  title?: string;
  description?: string;
  datePosted?: string;
  validThrough?: string;
  employmentType?: string | string[];
  hiringOrganization?: { name?: string; sameAs?: string; url?: string } | string;
  jobLocation?: { address?: Addr | string } | { address?: Addr | string }[];
  jobLocationType?: string;
  applicantLocationRequirements?: { name?: string } | { name?: string }[];
  baseSalary?: { currency?: string; value?: { value?: number | string; minValue?: number | string; maxValue?: number | string; unitText?: string } };
  directApply?: boolean;
  url?: string;
  identifier?: { value?: string | number } | string;
  occupationalCategory?: string;
  industry?: string;
}

const isType = (o: { "@type"?: string | string[] }, t: string) => (Array.isArray(o["@type"]) ? o["@type"] : [o["@type"]]).some((x) => x === t || x === `http://schema.org/${t}` || x === `https://schema.org/${t}`);

/** The page's JobPosting, wherever it sits (top level, a list, or an @graph). */
export function parseJobPosting(html: string): LdJob | null {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""));
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length) {
      const o = stack.pop();
      if (Array.isArray(o)) stack.push(...o);
      else if (o && typeof o === "object") {
        if (isType(o as LdJob, "JobPosting")) return o as LdJob;
        const g = (o as { "@graph"?: unknown })["@graph"];
        if (g) stack.push(g);
      }
    }
  }
  return null;
}

const STATES: Record<string, string> = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY" };
const STATE_CODES = new Set(Object.values(STATES));
const US_COUNTRY = /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i;

/** One JobPosting location as "City, ST" (US) or "City, Region, Country"; US or not (null = can't tell). */
export function ldPlace(a: Addr | string | undefined): { text: string; us: boolean | null } {
  if (!a) return { text: "", us: null };
  if (typeof a === "string") return { text: a.trim(), us: /\b(usa|united states)\b/i.test(a) ? true : null };
  const city = (a.addressLocality ?? "").trim();
  const regionRaw = (a.addressRegion ?? "").trim();
  const country = (typeof a.addressCountry === "string" ? a.addressCountry : a.addressCountry?.name ?? "").trim();
  const region = STATES[regionRaw.toLowerCase()] ?? regionRaw;
  const us = country ? US_COUNTRY.test(country) : STATE_CODES.has(region.toUpperCase()) ? true : null;
  const text = us ? [city, region.toUpperCase().length === 2 ? region.toUpperCase() : region].filter(Boolean).join(", ") : [city, region, country].filter(Boolean).join(", ");
  return { text, us };
}

/** Yearly USD band in thousands from baseSalary, when given as data. */
export function ldPay(s: LdJob["baseSalary"]): [number, number] | null {
  if (!s?.value || (s.currency && s.currency.toUpperCase() !== "USD")) return null;
  const v = s.value;
  const lo = Number(v.minValue ?? v.value);
  const hi = Number(v.maxValue ?? v.value);
  if (!(lo > 0) || !(hi >= lo)) return null;
  const unit = (v.unitText ?? "YEAR").toUpperCase();
  const mult = unit === "HOUR" ? 2080 : unit === "MONTH" ? 12 : unit === "WEEK" ? 52 : unit === "YEAR" ? 1 : 0;
  if (!mult) return null;
  const k = (n: number) => Math.round((n * mult) / 1000);
  return k(lo) >= 20 && k(hi) <= 2000 ? [k(lo), k(hi)] : null;
}

export const orgName = (j: LdJob): string | null => {
  const o = j.hiringOrganization;
  const n = typeof o === "string" ? o : o?.name;
  return n?.trim() ? decodeEntities(n.trim()) : null;
};

/** Turn a job page's JobPosting into a Posting. Null when the posting has expired. */
export function mapLdJob(url: URL, j: LdJob, now = new Date()): Posting | null {
  const until = toDate(j.validThrough);
  if (until && until.getTime() < now.getTime() - 86_400_000) return null;
  const locs = j.jobLocation ? (Array.isArray(j.jobLocation) ? j.jobLocation : [j.jobLocation]) : [];
  const remote = /telecommute/i.test(j.jobLocationType ?? "");
  const places = locs.map((l) => ldPlace(l.address));
  const reqs = j.applicantLocationRequirements ? (Array.isArray(j.applicantLocationRequirements) ? j.applicantLocationRequirements : [j.applicantLocationRequirements]) : [];
  let locations = places.map((p) => (p.us ? `${p.text}${p.text ? ", " : ""}USA`.replace(/^, /, "") : p.text)).filter(Boolean);
  if (remote) {
    const where = reqs.map((r) => (r.name ?? "").trim()).filter(Boolean);
    const usRemote = where.some((w) => US_COUNTRY.test(w)) || (!where.length && places.some((p) => p.us));
    locations = usRemote ? ["Remote - USA"] : where.length ? where.map((w) => `Remote - ${w}`) : ["Remote"];
  }
  const et = Array.isArray(j.employmentType) ? j.employmentType[0] : j.employmentType;
  const id = url.pathname.replace(/\/$/, "") + url.search;
  const link = url.toString();
  const workplace: WorkSetting | null = remote ? "Remote" : null;
  const desc = j.description ?? "";
  return {
    atsJobId: id.slice(0, 300),
    title: decodeEntities((j.title ?? "").replace(/<[^>]+>/g, "")).trim(),
    // Some sites escape the HTML inside the JSON ("&lt;p&gt;").
    html: /&lt;\/?[a-z]/i.test(desc) && !/<[a-z]/i.test(desc) ? decodeEntities(desc) : desc,
    locations: [...new Set(locations)],
    department: j.occupationalCategory?.trim() || j.industry?.trim() || null,
    workplace,
    postedAt: toDate(j.datePosted),
    applyUrl: link,
    postingUrl: link,
    pay: ldPay(j.baseSalary),
    employmentType: et?.trim() || null,
  };
}

// ---------------------------------------------------------------------------
// Readers

/** Employer names seen while reading each site (from hiringOrganization), for the company name. */
const names = new Map<string, string>();
export const careersiteName = (board: string): string | null => names.get(board.toLowerCase()) ?? null;

/** Software-looking job pages (by the title in the address). */
const softwarePages = (urls: URL[]) => urls.filter((u) => {
  const t = titleFromPath(u.pathname);
  return !!t && !!classifyFamily(t, null);
});

async function readPages(site: Site, urls: URL[], limit: number, stopAt?: number): Promise<{ postings: Posting[]; orgs: Map<string, number> }> {
  const postings: Posting[] = [];
  const orgs = new Map<string, number>();
  for (const u of urls.slice(0, limit)) {
    if (stopAt && Date.now() > stopAt) break;
    if (!robotsAllowsPath(site.rules, u.pathname + u.search)) continue;
    try {
      const j = parseJobPosting(await getText(site.host, u.toString()));
      if (!j) continue;
      const n = orgName(j);
      if (n) orgs.set(n, (orgs.get(n) ?? 0) + 1);
      const p = mapLdJob(u, j);
      if (p && (!US_ONLY || p.locations.length === 0 || p.locations.some((l) => /USA$|^Remote$/.test(l)))) postings.push(p);
    } catch (e) {
      // One page failing is skipped (tried again next run); the site going away is not.
      if (e instanceof AtsError && e.status === 429) throw e;
    }
  }
  return { postings, orgs };
}

/** Several employers' names across one site's jobs: a job board or staffing site, not an employer. */
export function manyEmployers(orgs: Map<string, number>): boolean {
  const total = [...orgs.values()].reduce((a, b) => a + b, 0);
  const top = Math.max(0, ...orgs.values());
  return orgs.size >= 3 && total >= 5 && top / total < 0.7;
}

/**
 * For the verifier: the software-looking job pages, up to CAREERSITE_SAMPLE of them read, and
 * feedSize = every job page in the sitemaps. A site with fewer than 3 software-looking addresses
 * returns those alone (the verifier then calls it "few jobs") without opening any page.
 */
export async function listCareersitePostings(board: string): Promise<Posting[]> {
  const host = checkHost(board);
  const site = await openSite(host);
  const urls = await jobPages(site);
  const sw = softwarePages(urls);
  if (sw.length < 3) return Object.assign([] as Posting[], { feedSize: urls.length });
  const { postings, orgs } = await readPages(site, sw, SAMPLE);
  if (manyEmployers(orgs)) throw new AtsError(`job board with many employers: ${host}`, 404);
  const top = [...orgs].sort((a, b) => b[1] - a[1])[0];
  if (top) names.set(host, top[0]);
  // Only part of the software pages were opened: count the rest as they look from their address,
  // so a site with 200 software pages is not judged on the 20 we read.
  const share = postings.length / Math.min(sw.length, SAMPLE);
  const unread = Math.round(Math.max(0, sw.length - SAMPLE) * share);
  const rest: Posting[] = sw.slice(SAMPLE, SAMPLE + unread).map((u) => ({
    atsJobId: u.pathname + u.search,
    title: titleFromPath(u.pathname) ?? "",
    html: "",
    locations: postings[0]?.locations ?? [],
    department: null,
    workplace: null,
    postedAt: null,
    applyUrl: u.toString(),
    postingUrl: u.toString(),
    pay: null,
    employmentType: null,
  }));
  return Object.assign([...postings, ...rest], { feedSize: urls.length });
}

export async function fetchCareersite(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const host = checkHost(board);
  const site = await openSite(host);
  const urls = await jobPages(site);
  const known = ctx.known ?? new Set<string>();
  const sw = softwarePages(urls);
  const id = (u: URL) => (u.pathname.replace(/\/$/, "") + u.search).slice(0, 300);
  // Jobs we hold whose page is still listed: kept as they are (empty title = no title re-check).
  const out: Posting[] = urls
    .filter((u) => known.has(id(u)))
    .map((u) => ({ atsJobId: id(u), title: "", html: "", locations: [], department: null, workplace: null, postedAt: null, applyUrl: u.toString(), postingUrl: u.toString(), pay: null, employmentType: null, unchanged: true }));
  const todo = sw.filter((u) => !known.has(id(u)));
  const { postings, orgs } = await readPages(site, todo, MAX_DETAILS, ctx.stopAt);
  if (manyEmployers(orgs)) throw new AtsError(`job board with many employers: ${host}`, 404);
  out.push(...postings);
  return Object.assign(out, { feedSize: urls.length });
}

/** Hosts from a list of domains or URLs (one per line, any extra columns ignored). */
export function hostsFromList(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.)+[a-z]{2,24})\b/i.exec(line);
    if (!m) continue;
    const h = m[1].toLowerCase().replace(/^www\./, "");
    if (HOST.test(h) && !NOT_EMPLOYER_SITE.test(h)) out.add(h);
  }
  return [...out];
}
