// Company discovery: collect job board names from open data into board_candidates,
// then verify them against the live ATS API and promote boards with enough open
// tech jobs into companies. Runs from GitHub Actions (scripts/discover.ts).
import type postgres from "postgres";
import { AtsError, FETCHERS, type AtsName, type Posting } from "./ats";
import { getJson } from "./ats/types";
import { listBamboohrPostings } from "./ats/bamboohr";
import { careersiteName, hostsFromList, listCareersitePostings } from "./ats/careersite";
import { JOBVITE_RESERVED, jobviteName, listJobvitePostings } from "./ats/jobvite";
import { eightfoldName, listEightfoldPostings } from "./ats/eightfold";
import { listOraclePostings, oracleName } from "./ats/oracle";
import { icimsName, listIcimsPostings } from "./ats/icims";
import { recruiteeName } from "./ats/recruitee";
import { listRipplingPostings, ripplingName } from "./ats/rippling";
import { workableName } from "./ats/workable";
import { listWorkdayPostings, parseWorkdayBoard } from "./ats/workday";
import { baseDomain, cleanCompanyName, colorFor, collectCompany, ensureSetup, isTechEmployer, needsStrictTitles, notAnEmployer, staffingFeed } from "./collector";
import { hasSoftwareSignal, mostlyNonSoftwareTitles } from "./classify";
import { db } from "./db";
import { normalize } from "./normalize";

export interface Candidate {
  ats: AtsName;
  board: string;
  name?: string | null;
}

const ATS_NAMES: AtsName[] = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "workday", "gem", "rippling", "recruitee", "icims", "eightfold", "oracle", "bamboohr", "jobvite", "careersite"];
// Boards whose names are case-sensitive in their API; the rest are stored lowercase.
// Career sites are named by their host, e.g. "careers.acme.com".
const KEEP_CASE = new Set<AtsName>(["ashby", "smartrecruiters", "workday", "rippling", "oracle"]);
const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Board names from URLs

// Path segments on the ATS hosts that are not company boards.
const RESERVED = new Set(["embed", "v1", "jobs", "api", "images", "assets", "static", "favicon.ico", "robots.txt", "sitemap.xml", "_next", "careers", "apply", "job", "search", "login", "privacy", "terms"]);
// workable.com hosts that are not company boards.
const WORKABLE_HOSTS = new Set(["www.workable.com", "apply.workable.com", "jobs.workable.com", "resources.workable.com", "help.workable.com", "engineering.workable.com", "careers.workable.com"]);
// Workday paths that are not career sites.
const WORKDAY_RESERVED = new Set(["wday", "refreshfacet", "robots.txt", "favicon.ico", "sitemap.xml", "assets", "static"]);
const BOARD_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
// {company}.recruitee.com hosts that are not company boards.
const RECRUITEE_HOSTS = new Set(["www", "app", "api", "blog", "support", "help", "careers", "status", "docs", "cdn", "assets", "static", "partners", "developers", "auth", "login"]);
// {x}.icims.com hosts that are iCIMS's own sites, not employer portals.
const ICIMS_HOSTS = new Set(["developer-community", "careers-icims", "cdn-icims", "login-icims"]);
// {x}.bamboohr.com hosts that are BambooHR's own, not employer career sites.
const BAMBOOHR_HOSTS = new Set(["www", "app", "api", "help", "support", "status", "partners", "marketplace", "documentation", "login", "secure", "careers", "jobs", "static", "cdn"]);
// {x}.eightfold.ai hosts that are Eightfold's own sites, not employer career sites.
const EIGHTFOLD_HOSTS = new Set(["www", "app", "api", "app-wu", "app-eu", "demo", "static", "docs", "help", "support", "status", "careers", "eightfold", "login"]);
// Paths on ats.rippling.com and jobs.gem.com that are not boards.
const PATH_RESERVED = new Set(["api", "internal", "static", "assets", "_next", "favicon.ico", "robots.txt", "sitemap.xml", "jobs", "embed", "login", "careers", "search"]);

/** "https://boards.greenhouse.io/stripe/jobs/123" -> { ats: "greenhouse", board: "stripe" }. */
export function boardFromUrl(raw: string): Candidate | null {
  let u: URL;
  try {
    u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split("/").filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  let ats: AtsName;
  let board: string | null | undefined;
  const wd = /^([a-z0-9][a-z0-9-]*)\.(wd\d{1,3})\.myworkdayjobs\.com$/.exec(host);
  if (wd) {
    // {tenant}.{shard}.myworkdayjobs.com/[en-US/]{site}/job/...  ->  "{tenant}.{shard}/{site}"
    const rest = /^[a-z]{2}(-[A-Za-z]{2})?$/.test(segs[0] ?? "") ? segs.slice(1) : segs;
    const site = rest[0];
    if (!site || WORKDAY_RESERVED.has(site.toLowerCase())) return null;
    const b = parseWorkdayBoard(`${wd[1]}.${wd[2]}/${site}`);
    return b ? { ats: "workday", board: `${b.tenant}.${b.shard}/${b.site}` } : null;
  }
  // iCIMS portals: {portal}-{customer}.icims.com/jobs/... -> board "{portal}-{customer}".
  // Only job pages count, so iCIMS's own sites (www, community ...) never match.
  const ic = /^([a-z0-9][a-z0-9-]{0,62})\.icims\.com$/.exec(host);
  if (ic) return segs[0]?.toLowerCase() === "jobs" && ic[1].includes("-") && !ICIMS_HOSTS.has(ic[1]) ? { ats: "icims", board: ic[1] } : null;
  // Eightfold: {tenant}.eightfold.ai/careers...?domain={employer domain} -> "{host}|{domain}".
  // Every API call needs the employer's domain, so only links that carry it count.
  const ef = /^([a-z0-9][a-z0-9-]{0,62})\.eightfold\.ai$/.exec(host);
  if (ef) {
    const domain = (u.searchParams.get("domain") ?? "").toLowerCase().trim();
    if (EIGHTFOLD_HOSTS.has(ef[1]) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) || domain.endsWith("eightfold.ai")) return null;
    return { ats: "eightfold", board: `${host}|${domain}` };
  }
  // Oracle Recruiting Cloud: {pod}.fa.{dc}.oraclecloud.com/hcmUI/CandidateExperience/{lang}/sites/{site}/...
  if (/^[a-z0-9-]+\.fa(\.[a-z0-9-]+)?\.oraclecloud\.com$/.test(host)) {
    const i = segs.findIndex((s) => s.toLowerCase() === "sites");
    const site = i > 0 && segs[0]?.toLowerCase() === "hcmui" ? segs[i + 1] : undefined;
    return site && /^[A-Za-z0-9_-]{1,40}$/.test(site) ? { ats: "oracle", board: `${host}|${site}` } : null;
  }
  // Jobvite: jobs.jobvite.com/{company}/jobs, /job/{id} or /search -> "{company}".
  if (host === "jobs.jobvite.com") {
    const [co, page] = segs;
    return co && /^[a-z0-9][a-z0-9-]{0,80}$/i.test(co) && !JOBVITE_RESERVED.has(co.toLowerCase()) && ["jobs", "job", "search"].includes((page ?? "").toLowerCase())
      ? { ats: "jobvite", board: co.toLowerCase() }
      : null;
  }
  // BambooHR: {company}.bamboohr.com/careers... (or /jobs/ on old sites) -> "{company}".
  if (host.endsWith(".bamboohr.com") && host.split(".").length === 3) {
    const sub = host.slice(0, -".bamboohr.com".length);
    const page = segs[0]?.toLowerCase();
    return !BAMBOOHR_HOSTS.has(sub) && (page === "careers" || page === "jobs") ? { ats: "bamboohr", board: sub } : null;
  }
  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host === "boards.eu.greenhouse.io" || host === "job-boards.eu.greenhouse.io") {
    ats = "greenhouse";
    board = segs[0] === "embed" ? u.searchParams.get("for") : segs[0];
    board = board?.toLowerCase();
  } else if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    ats = "lever";
    board = segs[0]?.toLowerCase();
    if (board && host === "jobs.eu.lever.co" && BOARD_RX.test(board) && !RESERVED.has(board)) return { ats, board: `eu:${board}` };
  } else if (host === "jobs.ashbyhq.com") {
    ats = "ashby";
    board = segs[0];
  } else if (host === "apply.workable.com") {
    ats = "workable";
    board = segs[0] === "api" ? null : segs[0]?.toLowerCase();
  } else if (host.endsWith(".workable.com") && !WORKABLE_HOSTS.has(host)) {
    // Older boards: {account}.workable.com
    ats = "workable";
    board = host.slice(0, -".workable.com".length);
  } else if (host === "jobs.gem.com") {
    ats = "gem";
    board = PATH_RESERVED.has((segs[0] ?? "").toLowerCase()) ? null : segs[0]?.toLowerCase();
  } else if (host === "ats.rippling.com") {
    // ats.rippling.com/[en-GB/]{board}/jobs/{uuid}
    ats = "rippling";
    const rest = /^[a-z]{2}(-[A-Za-z]{2})?$/.test(segs[0] ?? "") ? segs.slice(1) : segs;
    board = PATH_RESERVED.has((rest[0] ?? "").toLowerCase()) ? null : rest[0];
  } else if (host.endsWith(".recruitee.com") && host.split(".").length === 3) {
    ats = "recruitee";
    board = host.slice(0, -".recruitee.com".length);
    if (RECRUITEE_HOSTS.has(board)) return null;
  } else if (host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") {
    ats = "smartrecruiters";
    board = segs[0] === "oneclick-ui" || segs[0] === "ni" ? null : segs[0];
  } else return null;
  if (!board || !BOARD_RX.test(board) || RESERVED.has(board.toLowerCase())) return null;
  return { ats, board };
}

// ---------------------------------------------------------------------------
// Sources

/**
 * Common Crawl's URL index (free, monthly): every crawled page on the ATS hosts.
 * https://index.commoncrawl.org — one request at a time, with pauses, as they ask.
 */
const CC_PATTERNS = ["boards.greenhouse.io/*", "job-boards.greenhouse.io/*", "jobs.lever.co/*", "jobs.eu.lever.co/*", "jobs.ashbyhq.com/*", "apply.workable.com/*", "*.workable.com", "jobs.smartrecruiters.com/*", "careers.smartrecruiters.com/*", "*.myworkdayjobs.com", "jobs.gem.com/*", "ats.rippling.com/*", "*.recruitee.com", "*.icims.com", "*.eightfold.ai", "*.oraclecloud.com", "*.bamboohr.com", "jobs.jobvite.com/*"];

/** Index pages read between two saves of the boards found so far. */
const FLUSH_EVERY_PAGES = Number(process.env.CC_FLUSH_EVERY_PAGES ?? 5);

async function ccFetch(url: string, tries = 5): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(120_000) });
      if (res.ok) return await res.text();
      // No captures for this pattern in this crawl.
      if (res.status === 404) return "";
      if (i >= tries - 1 || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`HTTP ${res.status} from ${url}`);
    } catch (e) {
      if (i >= tries - 1) throw e;
    }
    await sleep(5_000 * 2 ** i);
  }
}

export async function fromCommonCrawl(
  opts: {
    crawls?: number;
    maxPages?: number;
    patterns?: string[];
    log?: (m: string) => void;
    /** Called with the boards found since the last call, after each pattern and at the end, so a
     *  crawl that is cut short (timeout, cancel) keeps what it already found. */
    onBatch?: (list: Candidate[]) => Promise<unknown>;
    /** Wall-clock time (ms) after which no new index pages are read; the crawl returns what it has. */
    deadline?: number;
  } = {},
): Promise<Candidate[]> {
  const log = opts.log ?? (() => {});
  const deadline = opts.deadline ?? Infinity;
  const late = () => Date.now() >= deadline;
  let unsaved: Candidate[] = [];
  const flush = async () => {
    if (!opts.onBatch || !unsaved.length) return;
    const list = unsaved;
    unsaved = [];
    try {
      await opts.onBatch(list);
    } catch (e) {
      // Keep them for the next flush rather than losing them.
      unsaved = list.concat(unsaved);
      log(`saving ${list.length} boards failed (${(e as Error).message}), will try again`);
    }
  };
  const crawls = (JSON.parse(await ccFetch("https://index.commoncrawl.org/collinfo.json")) as { id: string; "cdx-api": string }[]).slice(0, opts.crawls ?? 1);
  const found = new Map<string, Candidate>();
  const patterns = opts.patterns ?? CC_PATTERNS;
  // The index often answers 502/504 under load. Pages that still fail after ccFetch's own
  // retries are tried once more at the end, after a pause.
  const lost: { label: string; url: string }[] = [];
  const read = (body: string) => {
    for (const line of body.split("\n")) {
      if (!line) continue;
      try {
        const c = boardFromUrl((JSON.parse(line) as { url: string }).url);
        const key = c && `${c.ats}|${c.board.toLowerCase()}`;
        if (c && key && !found.has(key)) {
          found.set(key, c);
          unsaved.push(c);
        }
      } catch {
        /* not JSON: skip */
      }
    }
  };
  let skipped = 0;
  for (const crawl of crawls) {
    for (const pattern of patterns) {
      if (late()) {
        skipped++;
        continue;
      }
      const base = `${crawl["cdx-api"]}?url=${encodeURIComponent(pattern)}&output=json&fl=url`;
      let pages = 1;
      try {
        pages = Number(JSON.parse((await ccFetch(`${base}&showNumPages=true`)) || "{}").pages ?? 1);
      } catch (e) {
        // Page count unknown: read page 0 at the end, which is better than nothing.
        log(`${crawl.id} ${pattern}: page count failed (${(e as Error).message}), will retry page 0`);
        lost.push({ label: `${crawl.id} ${pattern} page 0`, url: `${base}&page=0` });
        continue;
      }
      const limit = Math.min(pages, opts.maxPages ?? 300);
      const before = found.size;
      let p = 0;
      for (; p < limit && !late(); p++) {
        try {
          read(await ccFetch(`${base}&page=${p}`));
        } catch (e) {
          log(`${crawl.id} ${pattern} page ${p}: ${(e as Error).message} (will retry)`);
          lost.push({ label: `${crawl.id} ${pattern} page ${p}`, url: `${base}&page=${p}` });
        }
        // Big patterns take many pages: save what they found every few pages, not only at the end.
        if ((p + 1) % FLUSH_EVERY_PAGES === 0) await flush();
        await sleep(1_000);
      }
      log(`${crawl.id} ${pattern}: ${p}/${pages} pages, ${found.size - before} new boards${p < limit ? " (time budget used up)" : ""}`);
      await flush();
    }
  }
  if (skipped) log(`time budget used up: skipped ${skipped} crawl/pattern pairs`);
  // Retry pass: fewer tries than the first pass (each try can wait 2 minutes), and only while
  // there is time left, so it can never hold up the verify step.
  if (lost.length && Date.now() + 150_000 < deadline) {
    log(`retrying ${lost.length} lost pages in 2 minutes`);
    await sleep(120_000);
    let ok = 0;
    let tried = 0;
    for (const l of lost) {
      if (late()) break;
      tried++;
      try {
        read(await ccFetch(l.url, 3));
        ok++;
      } catch (e) {
        log(`${l.label}: still failing (${(e as Error).message})`);
      }
      if (tried % FLUSH_EVERY_PAGES === 0) await flush();
      await sleep(2_000);
    }
    log(`recovered ${ok} of ${lost.length} lost pages${tried < lost.length ? ` (time budget used up after ${tried})` : ""}`);
    await flush();
  } else if (lost.length) {
    log(`not retrying ${lost.length} lost pages: time budget used up`);
  }
  await flush();
  return [...found.values()];
}

/** Top-level domains kept for career sites: generic ones and .us (US only for now). */
const SITE_TLDS = /\.(com|net|org|io|ai|co|dev|app|tech|us|inc|xyz|cloud|so|sh|gg|health|bio|energy|systems|software|solutions|security|jobs|careers|work|works|team|digital|tools|ly|me|tv)$/i;

/**
 * Career sites that mark their job pages with schema.org JobPosting, from Web Data Commons
 * (webdatacommons.org: the schema.org data in the Common Crawl, a yearly release; Dec 2024 found
 * JobPosting on ~63,000 hosts). The release page links a per-class list of the sites (PLD stats);
 * we read that list, not the multi-GB data itself. CAREERSITE_LIST_URL can point at any other
 * list (one domain or URL per line). Gzipped files are unzipped.
 */
export async function fromJobPostingSites(log: (m: string) => void = () => {}): Promise<Candidate[]> {
  const get = async (url: string): Promise<string> => {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(600_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    const size = Number(res.headers.get("content-length") ?? 0);
    if (size > 300 * 1048576) throw new Error(`${url} is ${Math.round(size / 1048576)} MB: too big, skipped`);
    const buf = Buffer.from(await res.arrayBuffer());
    return (buf[0] === 0x1f && buf[1] === 0x8b ? (await import("node:zlib")).gunzipSync(buf) : buf).toString("utf8");
  };
  let lists: string[];
  if (process.env.CAREERSITE_LIST_URL) lists = [process.env.CAREERSITE_LIST_URL];
  else {
    const page = process.env.WDC_SUBSETS_URL ?? "https://webdatacommons.org/structureddata/2024-12/stats/schema_org_subsets.html";
    const html = await get(page);
    const links = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => new URL(m[1], page).toString()).filter((u) => /jobposting/i.test(u));
    log(`web data commons: JobPosting links: ${links.join(" ") || "none"}`);
    // The per-site list ("pld" stats); never the data files themselves (gigabytes).
    lists = links.filter((u) => /pld|domain|host/i.test(u) && !/\.nq|quads|part_?\d/i.test(u)).slice(0, 2);
    if (!lists.length) throw new Error("no JobPosting site list linked from the Web Data Commons page");
  }
  const hosts = new Set<string>();
  for (const url of lists) {
    const text = await get(url);
    log(`${url}: ${text.split("\n").length} lines; first: ${text.split("\n").slice(0, 3).join(" | ").slice(0, 300)}`);
    for (const h of hostsFromList(text)) if (SITE_TLDS.test(h)) hosts.add(h);
  }
  return [...hosts].map((board) => ({ ats: "careersite" as const, board }));
}

/** Curated list from github.com/ConorsCode/open-jobs-data (MIT). */
export async function fromOpenJobsData(): Promise<Candidate[]> {
  const list = (await getJson("https://raw.githubusercontent.com/ConorsCode/open-jobs-data/main/companies.json")) as { name?: string; platform?: string; slug?: string; workday?: { tenant?: string; site?: string; shard?: string } }[];
  const workday = list.flatMap((c) => {
    const w = c.workday;
    const b = c.platform === "workday" && w ? parseWorkdayBoard(`${w.tenant}.${w.shard}/${w.site}`) : null;
    return b ? [{ ats: "workday" as const, board: `${b.tenant}.${b.shard}/${b.site}`, name: c.name ?? null }] : [];
  });
  return list
    .filter((c) => c.platform !== "workday")
    .filter((c) => ATS_NAMES.includes(c.platform as AtsName) && typeof c.slug === "string" && BOARD_RX.test(c.slug.replace(/^eu:/, "")))
    .map((c): Candidate => ({ ats: c.platform as AtsName, board: KEEP_CASE.has(c.platform as AtsName) ? c.slug! : c.slug!.toLowerCase(), name: c.name ?? null }))
    .concat(workday);
}

/** A CSV with a header row: an ATS column (ats | platform | vendor) and a board column (board | slug | token), name optional. */
export function fromCsv(text: string): Candidate[] {
  const rows = parseCsv(text);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const ai = col("ats", "platform", "vendor", "ats_vendor");
  const bi = col("board", "slug", "token", "board_slug", "board_token");
  const ni = col("name", "company", "company_name");
  if (ai < 0 || bi < 0) throw new Error(`CSV needs an ats and a board column, got: ${head.join(", ")}`);
  const out: Candidate[] = [];
  for (const r of rows) {
    const ats = r[ai]?.trim().toLowerCase() as AtsName;
    let board = r[bi]?.trim();
    if (!ATS_NAMES.includes(ats) || !board) continue;
    if (ats === "workday") {
      const b = parseWorkdayBoard(board);
      if (!b) continue;
      board = `${b.tenant}.${b.shard}/${b.site}`;
    } else {
      if (!KEEP_CASE.has(ats)) board = board.toLowerCase();
      if (!BOARD_RX.test(board.replace(/^eu:/, ""))) continue;
    }
    out.push({ ats, board, name: ni >= 0 ? r[ni]?.trim() || null : null });
  }
  return out;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ---------------------------------------------------------------------------
// Candidates table

/** Add boards we haven't seen; known ones are left alone. Returns how many were new. */
export async function addCandidates(sql: postgres.Sql, list: Candidate[], source: string): Promise<number> {
  await ensureSetup(sql);
  let added = 0;
  for (let i = 0; i < list.length; i += 1000) {
    const rows = list.slice(i, i + 1000).map((c) => ({ ats: c.ats, board: c.board, name: c.name ?? null, source }));
    const out = await sql`insert into board_candidates ${sql(rows, "ats", "board", "name", "source")} on conflict (ats, lower(board)) do nothing returning id`;
    added += out.length;
  }
  // Boards we already collect from need no check.
  await sql`
    update board_candidates b set status = 'live'
    from companies c where c.ats = b.ats and lower(c.board) = lower(b.board) and b.status in ('new', 'few_jobs', 'dead', 'error')`;
  return added;
}

// ---------------------------------------------------------------------------
// Verifier

const RETRY_DAYS = Number(process.env.CANDIDATE_RETRY_DAYS ?? 30);
/**
 * Stop promoting new companies once the database is this big. It was 700 MB for Neon's free
 * plan (1 GB). Since Dec 13 the database is on Neon Launch, where storage has no cap and costs
 * $0.35 per GB-month, so the guard is now only there to stop a runaway (Dec 16: 677 MB, which
 * would have stopped promotions within a day).
 */
const MAX_DB_MB = Number(process.env.MAX_DB_MB ?? 3000);
/**
 * Boards checked at the same time. Each hiring system keeps its own polite lane (ATS_GAP_MS and
 * ATS_MAX_IN_FLIGHT), so more workers only means different systems are checked side by side:
 * before Dec 16 four workers spent most of the run waiting on a few slow boards.
 */
const VERIFY_CONCURRENCY = Number(process.env.VERIFY_CONCURRENCY ?? 12);
/** Pause per worker between boards, so a big batch doesn't trip the ATS's rate limits. */
const VERIFY_PAUSE_MS = Number(process.env.VERIFY_PAUSE_MS ?? 250);
/** A board that takes longer than this to list is recorded as an error and tried again tomorrow. */
const BOARD_TIMEOUT_MS = Number(process.env.VERIFY_BOARD_TIMEOUT_MS ?? 150_000);
/** Failures (not 404s) before a board is called dead. */
const MAX_ERROR_ATTEMPTS = 4;
/**
 * Minimum gap between two requests to the same ATS, across all workers. Greenhouse answered
 * HTTP 429 to ~800 boards when four workers checked it back to back (Dec 10), so it gets its own
 * slow lane. Since Dec 16 every system has a lane, because twelve workers could otherwise all
 * land on one of them at once.
 */
const ATS_GAP_MS: Partial<Record<AtsName, number>> = {
  greenhouse: Number(process.env.VERIFY_GREENHOUSE_GAP_MS ?? 1500),
  lever: Number(process.env.VERIFY_LEVER_GAP_MS ?? 500),
  ashby: Number(process.env.VERIFY_ASHBY_GAP_MS ?? 500),
  workable: Number(process.env.VERIFY_WORKABLE_GAP_MS ?? 1000),
  smartrecruiters: Number(process.env.VERIFY_SMARTRECRUITERS_GAP_MS ?? 1000),
  workday: Number(process.env.VERIFY_WORKDAY_GAP_MS ?? 2000),
  gem: Number(process.env.VERIFY_GEM_GAP_MS ?? 500),
  rippling: Number(process.env.VERIFY_RIPPLING_GAP_MS ?? 1000),
  recruitee: Number(process.env.VERIFY_RECRUITEE_GAP_MS ?? 500),
  icims: Number(process.env.VERIFY_ICIMS_GAP_MS ?? 1000),
  eightfold: Number(process.env.VERIFY_EIGHTFOLD_GAP_MS ?? 1000),
  oracle: Number(process.env.VERIFY_ORACLE_GAP_MS ?? 1000),
  bamboohr: Number(process.env.VERIFY_BAMBOOHR_GAP_MS ?? 500),
  jobvite: Number(process.env.VERIFY_JOBVITE_GAP_MS ?? 1000),
  // Every career site is a different web site with its own one-at-a-time queue (careersite.ts),
  // so this lane only spaces out starting new sites.
  careersite: Number(process.env.VERIFY_CAREERSITE_GAP_MS ?? 250),
};
/**
 * Boards of one system being checked at once. Listing some boards takes minutes (a big Oracle
 * site, a Workday tenant paging through thousands of jobs); this stops them from holding every
 * worker while the other systems' boards wait.
 */
const ATS_MAX_IN_FLIGHT = Number(process.env.VERIFY_MAX_PER_ATS ?? 3);
/** Systems where each board is a separate web site, so more can be checked at once. */
const MAX_IN_FLIGHT: Partial<Record<AtsName, number>> = { careersite: Number(process.env.VERIFY_MAX_CAREERSITES ?? 6) };
/** Systems whose readers fetch one page per job description. A board of theirs that goes live is
 *  read in full by the next collector run instead of inside the verifier, so the verifier keeps
 *  checking boards (that first read can take minutes). */
const LIST_ONLY = new Set<AtsName>(["workday", "rippling", "icims", "eightfold", "oracle", "bamboohr", "jobvite", "careersite"]);
/** After a 429 an ATS waits 1, 2, 4 ... minutes; after this many 429s in a row it is left for the next run. */
const MAX_RATE_LIMITS = Number(process.env.VERIFY_MAX_429 ?? 4);

export interface VerifySummary {
  checked: number;
  promoted: string[];
  fewJobs: number;
  dead: number;
  errors: number;
  remaining: number;
  dbMb: number;
  stopped?: string;
  rateLimited?: number;
  /** ATSs that kept answering 429 and were left for the next run. */
  paused?: string[];
  /** Per hiring system: boards checked, went live, and the seconds spent listing them. */
  byAts?: Record<string, { checked: number; live: number; seconds: number; timeouts: number }>;
  ms: number;
}

const titleCase = (s: string) =>
  s
    .replace(/^eu:/, "")
    .replace(/\.wd\d+\/.*$/, "") // Workday: the tenant
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");

const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "company";

/** The company's display name: Greenhouse has it on the board; otherwise the source's name or the board name. */
async function companyName(c: { ats: AtsName; board: string; name: string | null }): Promise<string> {
  if (c.ats === "greenhouse") {
    try {
      const b = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.board)}`, 15_000)) as { name?: string };
      if (b.name?.trim()) return b.name.trim();
    } catch {
      /* fall through */
    }
  }
  if (!c.name?.trim() && c.ats === "workable") {
    const n = await workableName(c.board).catch(() => null);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "smartrecruiters") {
    try {
      const l = (await getJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.board)}/postings?limit=1`, 15_000)) as { content?: { company?: { name?: string } }[] };
      const n = l.content?.[0]?.company?.name?.trim();
      if (n) return n;
    } catch {
      /* fall through */
    }
  }
  if (!c.name?.trim() && c.ats === "recruitee") {
    const n = await recruiteeName(c.board).catch(() => null);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "icims") {
    const n = await icimsName(c.board).catch(() => null);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "oracle") {
    const n = await oracleName(c.board).catch(() => null);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "jobvite") {
    const n = await jobviteName(c.board);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "careersite") {
    // The employer named in the job pages' data, read while checking the site.
    const n = careersiteName(c.board);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "eightfold") {
    const n = eightfoldName(c.board);
    if (n) return n;
  }
  if (!c.name?.trim() && c.ats === "rippling") {
    const n = await ripplingName(c.board).catch(() => null);
    if (n) return n;
  }
  // iCIMS: "careers-australia-atlassian" -> the customer, "Atlassian".
  return c.name?.trim() || titleCase(c.ats === "icims" ? (c.board.split("-").pop() ?? c.board) : c.board);
}

/** The employer's own domain when the board name carries it (Eightfold: "{host}|{domain}"). */
export function boardDomain(ats: AtsName, board: string): string | null {
  if (ats === "eightfold") return board.split("|")[1]?.toLowerCase() || null;
  // Career sites: careers.acme.com -> acme.com (often the same employer we read from its hiring system).
  if (ats === "careersite") return baseDomain(board);
  return null;
}

async function uniqueSlug(sql: postgres.Sql, name: string, ats: string): Promise<string> {
  const base = slugify(name);
  for (const s of [base, `${base}-${ats}`, `${base}-2`, `${base}-3`, `${base}-${Date.now().toString(36)}`]) {
    const [hit] = await sql`select 1 from companies where slug = ${s}`;
    if (!hit) return s;
  }
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}

const dbSizeMb = async (sql: postgres.Sql) => {
  const [r] = await sql`select pg_database_size(current_database())::bigint as b`;
  return Math.round(Number(r.b) / 1048576);
};

interface CandidateRow {
  id: number;
  ats: AtsName;
  board: string;
  name: string | null;
  attempts: number;
}

/**
 * Check candidates that are new or due for a retry. Boards that look like tech employers
 * (isTechEmployer: 3+ US software jobs and 10+ of them or 10% of the feed) go live right away and get their first collection.
 */
export async function runVerifier(opts: {
  budgetMs: number;
  limit?: number;
  sql?: postgres.Sql;
  fetcher?: (ats: AtsName, board: string) => Promise<Posting[]>;
  /** Tests: per-ATS gaps and the first 429 back-off, in ms. */
  gaps?: Partial<Record<AtsName, number>>;
  backoffMs?: number;
  /** Tests: the per-board time limit, in ms. */
  boardTimeoutMs?: number;
}): Promise<VerifySummary> {
  const sql = opts.sql ?? db();
  const t0 = Date.now();
  await ensureSetup(sql);
  const s: VerifySummary = { checked: 0, promoted: [], fewJobs: 0, dead: 0, errors: 0, remaining: 0, dbMb: await dbSizeMb(sql), ms: 0 };
  // Workday, Rippling, iCIMS, Eightfold, Oracle, BambooHR and Jobvite read one page per description, so boards are judged from the list alone.
  const fetchBoard =
    opts.fetcher ??
    ((ats: AtsName, board: string) => (ats === "workday" ? listWorkdayPostings(board) : ats === "rippling" ? listRipplingPostings(board) : ats === "icims" ? listIcimsPostings(board) : ats === "eightfold" ? listEightfoldPostings(board) : ats === "oracle" ? listOraclePostings(board) : ats === "bamboohr" ? listBamboohrPostings(board) : ats === "jobvite" ? listJobvitePostings(board) : ats === "careersite" ? listCareersitePostings(board) : FETCHERS[ats](board)));
  const deadline = t0 + opts.budgetMs - 30_000;
  let budgetLeft = opts.limit ?? 20_000;
  const byAts: NonNullable<VerifySummary["byAts"]> = {};
  const stat = (ats: AtsName) => (byAts[ats] ??= { checked: 0, live: 0, seconds: 0, timeouts: 0 });

  // Per-ATS lanes: when each ATS may be called next, and how many 429s in a row it gave.
  const nextAt = new Map<AtsName, number>();
  const strikes = new Map<AtsName, number>();
  const paused = new Set<AtsName>();
  const gapFor = (ats: AtsName) => opts.gaps?.[ats] ?? ATS_GAP_MS[ats] ?? 0;
  /** Wait for this ATS's turn. False if the ATS was paused meanwhile or time ran out. */
  const takeTurn = async (ats: AtsName): Promise<boolean> => {
    const at = Math.max(Date.now(), nextAt.get(ats) ?? 0);
    nextAt.set(ats, at + gapFor(ats));
    if (at > Date.now()) await sleep(Math.min(at - Date.now(), Math.max(0, deadline - Date.now())));
    return !paused.has(ats) && Date.now() < deadline;
  };
  const rateLimited = (ats: AtsName) => {
    s.rateLimited = (s.rateLimited ?? 0) + 1;
    const n = (strikes.get(ats) ?? 0) + 1;
    strikes.set(ats, n);
    if (n >= MAX_RATE_LIMITS) paused.add(ats);
    else nextAt.set(ats, Math.max(nextAt.get(ats) ?? 0, Date.now() + (opts.backoffMs ?? 60_000) * 2 ** (n - 1)));
  };

  const due = (n: number) => sql<CandidateRow[]>`
    select id, ats, board, name, attempts from board_candidates
    where ats in ${sql(ATS_NAMES)}
      and not (ats = any(${[...paused]}::text[]))
      and not (id = any(${[...taken]}::int[]))
      and (status = 'new' or (status in ('few_jobs', 'dead', 'error', 'blocked') and next_check_at <= now()))
    -- New boards first; within them, take turns between hiring systems so every lane keeps
    -- working (a new source's boards don't wait behind thousands from an older one).
    order by (status = 'new') desc, row_number() over (partition by ats, (status = 'new') order by first_seen_at, id), id
    limit ${n}`;

  const check = async (c: CandidateRow) => {
    if (!(await takeTurn(c.ats))) return;
    s.checked++;
    let postings: Posting[];
    const st = stat(c.ats);
    st.checked++;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A board that takes too long is given up for this run (its request may still finish in
      // the background; the result is ignored) and tried again tomorrow.
      postings = await Promise.race([
        fetchBoard(c.ats, c.board),
        new Promise<never>((_, reject) => {
          const limit = opts.boardTimeoutMs ?? BOARD_TIMEOUT_MS;
          timer = setTimeout(() => reject(new AtsError(`timed out after ${Math.round(limit / 1000)} s`, null)), limit);
        }),
      ]);
      strikes.set(c.ats, 0);
    } catch (e) {
      if (/^timed out after/.test((e as Error).message)) st.timeouts++;
      const status = e instanceof AtsError ? e.status : null;
      if (status === 429) {
        // Rate limited: this ATS slows down (or stops for this run); the board is tried again without a strike.
        rateLimited(c.ats);
        await sql`update board_candidates set status = 'error', checked_at = now(), last_error = 'HTTP 429 (rate limited)', next_check_at = now() + interval '2 hours' where id = ${c.id}`;
        return;
      }
      if (/robots\.txt disallows/.test((e as Error).message)) {
        // The site asks bots not to read it: respect that, look again in 90 days.
        s.dead++;
        await sql`update board_candidates set status = 'blocked', checked_at = now(), last_error = ${(e as Error).message.slice(0, 200)}, next_check_at = now() + interval '90 days' where id = ${c.id}`;
        return;
      }
      const gone = status === 404 || status === 410 || c.attempts + 1 >= MAX_ERROR_ATTEMPTS;
      gone ? s.dead++ : s.errors++;
      await sql`
        update board_candidates set status = ${gone ? "dead" : "error"}, attempts = attempts + 1, checked_at = now(),
          last_error = ${String((e as Error).message).slice(0, 200)},
          next_check_at = now() + ${gone ? RETRY_DAYS * 24 : 24}::int * interval '1 hour'
        where id = ${c.id}`;
      return;
    } finally {
      clearTimeout(timer);
      st.seconds += (Date.now() - started) / 1000;
    }
    const ids = new Set<string>();
    let tech = 0;
    const titles: string[] = [];
    for (const p of postings) {
      if (ids.has(p.atsJobId)) continue;
      ids.add(p.atsJobId);
      if (normalize(p, "candidate")) {
        tech++;
        titles.push(p.title);
      }
    }
    // Engineering and construction firms: count only titles with a software word.
    const signalStrict = mostlyNonSoftwareTitles(titles);
    if (signalStrict) tech = titles.filter(hasSoftwareSignal).length;
    // Readers that drop non-tech postings early (Workday, Rippling, SmartRecruiters) say how big the feed was.
    const feed = (postings as { feedSize?: number }).feedSize ?? postings.length;
    if (!isTechEmployer(tech, feed)) {
      s.fewJobs++;
      await sql`
        update board_candidates set status = 'few_jobs', feed_jobs = ${feed}, tech_jobs = ${tech}, attempts = 0,
          checked_at = now(), last_error = null, next_check_at = now() + ${RETRY_DAYS}::int * interval '1 day'
        where id = ${c.id}`;
      return;
    }
    if (s.dbMb >= MAX_DB_MB) {
      // Over the size cap: leave it as 'new' for a later run.
      s.stopped = `database is ${s.dbMb} MB (cap ${MAX_DB_MB} MB): not promoting`;
      return;
    }
    // Big employers move between hiring systems and leave both online (Micron: Workday and
    // Eightfold). When the board names the employer's domain, skip it if that company is listed.
    const ownDomain = boardDomain(c.ats, c.board);
    if (ownDomain) {
      const stem = ownDomain.split(".").slice(-2)[0];
      const [dup] = await sql`select slug from companies where active and (domain = ${ownDomain} or slug = ${stem}) limit 1`;
      if (dup) {
        s.dead++;
        await sql`
          update board_candidates set status = 'dead', feed_jobs = ${feed}, tech_jobs = ${tech}, checked_at = now(),
            last_error = ${`same employer as ${dup.slug}`}, next_check_at = null
          where id = ${c.id}`;
        return;
      }
    }
    // Greenhouse names come from one more call to the same API: wait for its turn.
    if (c.ats === "greenhouse" && !c.name?.trim()) await takeTurn("greenhouse");
    const rawName = await companyName(c);
    const name = cleanCompanyName(rawName) ?? rawName;
    const notEmployer = notAnEmployer(c.board, name) ?? staffingFeed(postings.map((p) => p.html));
    if (notEmployer) {
      s.dead++;
      await sql`
        update board_candidates set status = 'dead', feed_jobs = ${feed}, tech_jobs = ${tech}, checked_at = now(),
          last_error = ${notEmployer}, next_check_at = null
        where id = ${c.id}`;
      return;
    }
    const slug = await uniqueSlug(sql, name, c.ats);
    // List-only systems: no next_check_at, so the next collector run reads them first.
    const listOnly = LIST_ONLY.has(c.ats);
    const [co] = await sql`
      insert into companies (slug, name, ats, board, color, source, strict_titles, next_check_at)
      values (${slug}, ${name}, ${c.ats}, ${c.board}, ${colorFor(slug)}, 'discovered', ${signalStrict || needsStrictTitles(tech, feed)}, ${listOnly ? null : sql`now() + interval '1 hour'`})
      -- A discovered company switched off earlier comes back on when it qualifies again.
      on conflict (ats, board) do update set active = true where companies.source = 'discovered' and not companies.active
      returning id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source`;
    await sql`
      update board_candidates set status = 'live', feed_jobs = ${feed}, tech_jobs = ${tech}, attempts = 0,
        checked_at = now(), last_error = null, next_check_at = null
      where id = ${c.id}`;
    if (!co) return; // already a company
    s.promoted.push(co.slug as string);
    st.live++;
    // First collection with the postings we already have: the company is live now, not in 2 hours.
    // Postings from list-only systems have no descriptions yet; reading them one by one would hold
    // this worker for minutes, so the next collector run (every 3 hours) reads those instead.
    if (listOnly) {
      await sql`update companies set next_check_at = null where id = ${co.id}`;
      return;
    }
    await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => postings);
  };

  // One shared queue that is topped up as it drains, so a slow board holds up only its own
  // worker (before Dec 16 every batch of 40 waited for its slowest board).
  const taken = new Set<number>();
  const queue: CandidateRow[] = [];
  const inFlight = new Map<AtsName, number>();
  let exhausted = false;
  let refilling: Promise<void> | null = null;
  const refill = () =>
    (refilling ??= (async () => {
      try {
        if (exhausted || budgetLeft <= 0) return;
        const rows = await due(Math.min(VERIFY_CONCURRENCY * 20, budgetLeft));
        if (!rows.length) exhausted = true;
        budgetLeft -= rows.length;
        for (const r of rows) taken.add(r.id), queue.push(r);
        // Re-measure now and then: each promotion adds jobs.
        s.dbMb = await dbSizeMb(sql);
      } finally {
        refilling = null;
      }
    })());
  /** The next board whose system has a free slot (paused systems' boards are dropped for this run). */
  const next = (): CandidateRow | null => {
    for (let k = 0; k < queue.length; k++) {
      const c = queue[k];
      if (paused.has(c.ats)) {
        queue.splice(k--, 1);
        continue;
      }
      // A system that just answered 429 goes single file until it answers normally again.
      const cap = (strikes.get(c.ats) ?? 0) > 0 ? 1 : (MAX_IN_FLIGHT[c.ats] ?? ATS_MAX_IN_FLIGHT);
      if ((inFlight.get(c.ats) ?? 0) < cap) return queue.splice(k, 1)[0];
    }
    return null;
  };
  const worker = async () => {
    while (Date.now() < deadline && !s.stopped) {
      if (queue.length < VERIFY_CONCURRENCY * 2) await refill();
      const c = next();
      if (!c) {
        if (exhausted && !queue.length) break;
        // Everything left belongs to systems that are busy: wait for a slot.
        await sleep(200);
        continue;
      }
      inFlight.set(c.ats, (inFlight.get(c.ats) ?? 0) + 1);
      // One bad board never stops the run: its error is recorded, and if even that fails, logged.
      await check(c)
        .catch(async (e) => {
          s.errors++;
          await sql`update board_candidates set status = 'error', attempts = attempts + 1, checked_at = now(), last_error = ${`internal: ${String(e?.message ?? e)}`.slice(0, 200)}, next_check_at = now() + interval '1 day' where id = ${c.id}`.catch(
            (e2) => console.error(`verifier: could not record error for ${c.ats}/${c.board}: ${(e2 as Error).message}`),
          );
        })
        .finally(() => inFlight.set(c.ats, (inFlight.get(c.ats) ?? 1) - 1));
      await sleep(VERIFY_PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: VERIFY_CONCURRENCY }, worker));
  s.dbMb = await dbSizeMb(sql);
  const [{ n }] = await sql`select count(*)::int as n from board_candidates where status = 'new' or (status in ('few_jobs', 'dead', 'error', 'blocked') and next_check_at <= now())`;
  s.remaining = n;
  if (paused.size) s.paused = [...paused];
  s.byAts = byAts;
  s.ms = Date.now() - t0;
  return s;
}
