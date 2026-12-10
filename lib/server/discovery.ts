// Company discovery: collect job board names from open data into board_candidates,
// then verify them against the live ATS API and promote boards with enough open
// tech jobs into companies. Runs from GitHub Actions (scripts/discover.ts).
import type postgres from "postgres";
import { AtsError, FETCHERS, type AtsName, type Posting } from "./ats";
import { getJson } from "./ats/types";
import { workableName } from "./ats/workable";
import { listWorkdayPostings, parseWorkdayBoard } from "./ats/workday";
import { colorFor, collectCompany, ensureSetup, isTechEmployer, needsStrictTitles } from "./collector";
import { db } from "./db";
import { normalize } from "./normalize";

export interface Candidate {
  ats: AtsName;
  board: string;
  name?: string | null;
}

const ATS_NAMES: AtsName[] = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "workday"];
// Boards whose names are case-sensitive in their API; the rest are stored lowercase.
const KEEP_CASE = new Set<AtsName>(["ashby", "smartrecruiters", "workday"]);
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
const CC_PATTERNS = ["boards.greenhouse.io/*", "job-boards.greenhouse.io/*", "jobs.lever.co/*", "jobs.eu.lever.co/*", "jobs.ashbyhq.com/*", "apply.workable.com/*", "*.workable.com", "jobs.smartrecruiters.com/*", "careers.smartrecruiters.com/*", "*.myworkdayjobs.com"];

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

export async function fromCommonCrawl(opts: { crawls?: number; maxPages?: number; log?: (m: string) => void } = {}): Promise<Candidate[]> {
  const log = opts.log ?? (() => {});
  const crawls = (JSON.parse(await ccFetch("https://index.commoncrawl.org/collinfo.json")) as { id: string; "cdx-api": string }[]).slice(0, opts.crawls ?? 1);
  const found = new Map<string, Candidate>();
  for (const crawl of crawls) {
    for (const pattern of CC_PATTERNS) {
      const base = `${crawl["cdx-api"]}?url=${encodeURIComponent(pattern)}&output=json&fl=url`;
      let pages = 1;
      try {
        pages = Number(JSON.parse((await ccFetch(`${base}&showNumPages=true`)) || "{}").pages ?? 1);
      } catch (e) {
        log(`${crawl.id} ${pattern}: page count failed (${(e as Error).message}), skipping`);
        continue;
      }
      const limit = Math.min(pages, opts.maxPages ?? 300);
      const before = found.size;
      for (let p = 0; p < limit; p++) {
        let body = "";
        try {
          body = await ccFetch(`${base}&page=${p}`);
        } catch (e) {
          log(`${crawl.id} ${pattern} page ${p}: ${(e as Error).message}`);
          continue;
        }
        for (const line of body.split("\n")) {
          if (!line) continue;
          try {
            const c = boardFromUrl((JSON.parse(line) as { url: string }).url);
            if (c) found.set(`${c.ats}|${c.board.toLowerCase()}`, c);
          } catch {
            /* not JSON: skip */
          }
        }
        await sleep(1_000);
      }
      log(`${crawl.id} ${pattern}: ${limit}/${pages} pages, ${found.size - before} new boards`);
    }
  }
  return [...found.values()];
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
/** Stop promoting new companies once the database is this big (Neon free = 1 GB). */
const MAX_DB_MB = Number(process.env.MAX_DB_MB ?? 700);
const VERIFY_CONCURRENCY = Number(process.env.VERIFY_CONCURRENCY ?? 4);
/** Pause per worker between boards, so a big batch doesn't trip the ATS's rate limits. */
const VERIFY_PAUSE_MS = Number(process.env.VERIFY_PAUSE_MS ?? 250);
/** Failures (not 404s) before a board is called dead. */
const MAX_ERROR_ATTEMPTS = 4;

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
  return c.name?.trim() || titleCase(c.board);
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
export async function runVerifier(opts: { budgetMs: number; limit?: number; sql?: postgres.Sql; fetcher?: (ats: AtsName, board: string) => Promise<Posting[]> }): Promise<VerifySummary> {
  const sql = opts.sql ?? db();
  const t0 = Date.now();
  await ensureSetup(sql);
  const s: VerifySummary = { checked: 0, promoted: [], fewJobs: 0, dead: 0, errors: 0, remaining: 0, dbMb: await dbSizeMb(sql), ms: 0 };
  // Workday reads one page per description, so boards are judged from the list alone.
  const fetchBoard = opts.fetcher ?? ((ats: AtsName, board: string) => (ats === "workday" ? listWorkdayPostings(board) : FETCHERS[ats](board)));
  const deadline = t0 + opts.budgetMs - 30_000;
  let pauseUntil = 0;
  let budgetLeft = opts.limit ?? 3000;

  const due = (n: number) => sql<CandidateRow[]>`
    select id, ats, board, name, attempts from board_candidates
    where ats in ${sql(ATS_NAMES)}
      and (status = 'new' or (status in ('few_jobs', 'dead', 'error', 'blocked') and next_check_at <= now()))
    order by (status = 'new') desc, first_seen_at, id
    limit ${n}`;

  const check = async (c: CandidateRow) => {
    s.checked++;
    let postings: Posting[];
    try {
      postings = await fetchBoard(c.ats, c.board);
    } catch (e) {
      const status = e instanceof AtsError ? e.status : null;
      if (status === 429) {
        // Rate limited: everyone waits, and this board is tried again later without a strike.
        s.rateLimited = (s.rateLimited ?? 0) + 1;
        pauseUntil = Math.max(pauseUntil, Date.now() + 30_000);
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
    }
    const ids = new Set<string>();
    let tech = 0;
    for (const p of postings) {
      if (ids.has(p.atsJobId)) continue;
      ids.add(p.atsJobId);
      if (normalize(p, "candidate")) tech++;
    }
    if (!isTechEmployer(tech, postings.length)) {
      s.fewJobs++;
      await sql`
        update board_candidates set status = 'few_jobs', feed_jobs = ${postings.length}, tech_jobs = ${tech}, attempts = 0,
          checked_at = now(), last_error = null, next_check_at = now() + ${RETRY_DAYS}::int * interval '1 day'
        where id = ${c.id}`;
      return;
    }
    if (s.dbMb >= MAX_DB_MB) {
      // Over the size cap: leave it as 'new' for a later run.
      s.stopped = `database is ${s.dbMb} MB (cap ${MAX_DB_MB} MB): not promoting`;
      return;
    }
    const name = await companyName(c);
    const slug = await uniqueSlug(sql, name, c.ats);
    const [co] = await sql`
      insert into companies (slug, name, ats, board, color, source, strict_titles, next_check_at)
      values (${slug}, ${name}, ${c.ats}, ${c.board}, ${colorFor(slug)}, 'discovered', ${needsStrictTitles(tech, postings.length)}, now() + interval '1 hour')
      -- A discovered company switched off earlier comes back on when it qualifies again.
      on conflict (ats, board) do update set active = true where companies.source = 'discovered' and not companies.active
      returning id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source`;
    await sql`
      update board_candidates set status = 'live', feed_jobs = ${postings.length}, tech_jobs = ${tech}, attempts = 0,
        checked_at = now(), last_error = null, next_check_at = null
      where id = ${c.id}`;
    if (!co) return; // already a company
    s.promoted.push(co.slug as string);
    // First collection with the postings we already have: the company is live now, not in 2 hours.
    // (Workday postings here have no descriptions yet: collect it for real.)
    await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, c.ats === "workday" ? undefined : async () => postings);
  };

  while (Date.now() < deadline && budgetLeft > 0 && !s.stopped) {
    const batch = await due(Math.min(VERIFY_CONCURRENCY * 10, budgetLeft));
    if (!batch.length) break;
    budgetLeft -= batch.length;
    let i = 0;
    const worker = async () => {
      while (i < batch.length && Date.now() < deadline && !s.stopped) {
        if (pauseUntil > Date.now()) await sleep(pauseUntil - Date.now());
        const c = batch[i++];
        await check(c).catch(async (e) => {
          s.errors++;
          await sql`update board_candidates set status = 'error', attempts = attempts + 1, checked_at = now(), last_error = ${`internal: ${String(e?.message ?? e)}`.slice(0, 200)}, next_check_at = now() + interval '1 day' where id = ${c.id}`;
        });
        await sleep(VERIFY_PAUSE_MS);
      }
    };
    await Promise.all(Array.from({ length: Math.min(VERIFY_CONCURRENCY, batch.length) }, worker));
    // Re-measure now and then: each promotion adds jobs.
    s.dbMb = await dbSizeMb(sql);
  }
  const [{ n }] = await sql`select count(*)::int as n from board_candidates where status = 'new' or (status in ('few_jobs', 'dead', 'error', 'blocked') and next_check_at <= now())`;
  s.remaining = n;
  s.ms = Date.now() - t0;
  return s;
}
