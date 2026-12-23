// The collector: fetch each company's board, normalize, upsert, close what's
// gone, mark reposts, and log how it went. Called by /api/cron/collect.
import type postgres from "postgres";
import { AtsError, FETCHERS, type AtsName, type FetchContext, type Posting } from "./ats";
import { SEED_CANDIDATES, SEED_COMPANIES, seedDomain } from "./companies";
import { skipRecordsOn, techKeep } from "./ai-jobs";
import { applySchema, db } from "./db";
import { classifyFamily, hasSoftwareSignal, mostlyNonSoftwareTitles } from "./classify";
import { normalize, type NormalizedJob } from "./normalize";
import { backfillStates } from "./us-states";
import { workdayBoardHost, workdayPaused } from "./ats/workday";

/**
 * How often each company is fetched, by tier (minutes). At most: collection runs once a week for now (see
 * collect-jobs.yml), so all of them are due each run. "cold" is 5 days, not 7, so a late start one
 * week doesn't make the next run skip them.
 */
const HOT_MINUTES = Number(process.env.RECHECK_MINUTES ?? 90);
const WARM_MINUTES = Number(process.env.WARM_RECHECK_MINUTES ?? 690);
const COLD_MINUTES = Number(process.env.COLD_RECHECK_MINUTES ?? 5 * 1440);
/**
 * Workday lists 20 jobs per request, so a big employer costs 50-150 requests a visit.
 * Visit those at most every ~6 hours (every third run) to stay polite.
 */
const WORKDAY_MIN_MINUTES = Number(process.env.WORKDAY_RECHECK_MINUTES ?? 330);
/** Workday companies started per run at most; the rest wait for the next run (spreads the load). */
const WORKDAY_PER_RUN = Number(process.env.WORKDAY_PER_RUN ?? 20);
/** After a 429, look again this much later. */
const RATE_LIMIT_RETRY_MINUTES = Number(process.env.RATE_LIMIT_RETRY_MINUTES ?? 180);
/** Open tech jobs a company needs for each tier. Also the bar to go live from board_candidates. */
export const HOT_JOBS = 20;
export const MIN_TECH_JOBS = Number(process.env.MIN_TECH_JOBS ?? 3);
/**
 * Discovered companies must look like tech employers: 3+ software jobs, and either
 * 10+ of them or at least 10% of everything they post. A builder with 200 openings and
 * 4 in-house IT roles stays out; Lucid (big, mostly hardware) stays in.
 */
const MIN_TECH_ANY = Number(process.env.MIN_TECH_ANY ?? 10);
const MIN_TECH_SHARE = Number(process.env.MIN_TECH_SHARE ?? 0.1);
/** Below this share of software jobs, titles need a clear software word (see classifyFamily strict). */
const STRICT_BELOW_SHARE = 0.25;
// Boards that list jobs but aren't one employer hiring: investors' portfolio boards, gig-task
// marketplaces, and a company's second board (prospects, campus, university recruiting).
const NOT_EMPLOYER_NAMES = /^(prolific( academic)?( ltd)?|signalfire|pear vc)$/i;
// Job aggregators and staffing agencies that post other companies' jobs (Dec 14 check, widened
// Dec 15 after a user still found staffing firms: match the name anywhere, any legal suffix).
const STAFFING_NAMES = new RegExp(
  "\\b(" +
    [
      "jobgether", "decircle", "raydar", "procom", "sonsoft", "atria group", "artech",
      "teksystems", "insight global", "robert half", "kforce", "randstad", "apex systems", "cybercoders",
      "motion recruitment", "aerotek", "experis", "collabera", "mindlance", "diverse lynx", "russell tobin",
      "beacon hill staffing", "vaco", "jobot", "dhi group", "lensa", "jooble", "talentify", "ziprecruiter",
      "infojini", "pyramid consulting", "judge group", "akkodis", "modis", "hays", "addison group", "yoh services",
      "system one", "kelly services", "adecco", "manpowergroup", "allegis",
    ].join("|") +
    ")\\b",
  "i",
);
const NOT_EMPLOYER = [
  { re: /(^|[\s_-])(vc|ventures|venture partners|portfolio|talent network|talent collective)($|[\s_-])/i, why: "investor or talent-network board" },
  { re: /(^|[\s_-])(prospects|campus|university[\s_-]recruiting|early[\s_-]talent[\s_-]board)($|[\s_-])/i, why: "a company's second board" },
  { re: /talent$/i, why: "staffing board" },
  { re: /talent[\s_-]?partners?|staffing|recruit(ing|ment)[\s_-]?(agency|partners?|services)/i, why: "staffing board" },
];

/**
 * A single posting that says outright it is for another company ("listed on behalf of a partner
 * company", "our client is"). Left out wherever it shows up, even on an employer's own board.
 */
const PARTNER_TEXT = /on behalf of (a|an|one of our) (partner company|partner|client)\b|on behalf of (our )?partner compan(y|ies)\b|\bour client,? (is|a|an)\b/i;
export const isPartnerPosting = (html: string | null | undefined) => !!html && PARTNER_TEXT.test(html);

/** Postings older than this are left out: a "live" ad up for over a year is an evergreen or a stale feed. */
export const MAX_POST_AGE_DAYS = Number(process.env.MAX_POST_AGE_DAYS ?? 365);
export const tooOld = (posted: Date, now: Date) => now.getTime() - posted.getTime() > MAX_POST_AGE_DAYS * 86_400_000;

// Postings that say they're for someone else's company: aggregators and staffing agencies.
const STAFFING_TEXT =
  /on behalf of (a |an |our |one of our )?(partner company|client)|\bour client,? (is|a|an)\b|\b(contract|temp)[- ]to[- ]hire\b|\bduration\s*:\s*\d+\+?\s*(months?|mos)\b|\bc2c\b|corp[- ]to[- ]corp/i;
/** Why a feed looks like a staffing agency or job aggregator rather than one employer (null = fine). */
export function staffingFeed(texts: string[]): string | null {
  const t = texts.filter(Boolean);
  if (t.length < 5) return null;
  const hits = t.filter((x) => STAFFING_TEXT.test(x)).length;
  return hits / t.length >= 0.4 ? `not an employer board (staffing or aggregator: ${hits} of ${t.length} postings are for clients)` : null;
}

/** Why this board is not one employer's own job board (null = fine). */
export function notAnEmployer(board: string, name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  if (NOT_EMPLOYER_NAMES.test(n)) return "not an employer board (portfolio or gig tasks)";
  if (STAFFING_NAMES.test(n)) return "not an employer board (staffing or job aggregator)";
  for (const r of NOT_EMPLOYER) if (r.re.test(board) || r.re.test(n)) return `not an employer board (${r.why})`;
  return null;
}

/**
 * Board titles that aren't the employer's name: "ATOMS Careers page" -> "ATOMS",
 * "Acme Careers" -> "Acme", "Acme Job Board" -> "Acme". Null when nothing changes.
 */
export function cleanCompanyName(name: string): string | null {
  const n = name.trim().replace(/\s*[-–|:]?\s*(?:careers?\s*(?:page|site|portal)?|jobs?\s*(?:board|page|site)?|job\s*openings|open\s*positions)$/i, "").trim();
  return n && n !== name.trim() && n.length >= 2 ? n : null;
}

const nameKey = (n: string) => (cleanCompanyName(n) ?? n).toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/(inc|llc|ltd|corp|corporation|co)$/, "");
/** "ATOMS Careers page" and "Atoms" name the same employer; "Atlas" and "Atoms" don't. */
export function sameEmployerName(a: string, b: string): boolean {
  const x = nameKey(a), y = nameKey(b);
  return x.length >= 2 && x === y;
}

/** Matching open jobs (same title and place) two boards need to count as one employer. */
const SAME_EMPLOYER_MIN = 5;
/** ...and the share of the smaller board's open jobs that must match. */
const SAME_EMPLOYER_SHARE = 0.6;

/**
 * Some employers run two job boards with the same postings (Atoms: "atoms" and "cssmerge"
 * on the same hiring system), so every job showed twice. When most of the smaller board's open
 * jobs (same title and place) are also open on another active company, the two are one
 * employer: the board with fewer jobs is switched off, and its tidier name is kept.
 * Returns a note for the run log, or null.
 */
export async function mergeSameEmployer(sql: postgres.Sql, c: { id: number; slug: string; name: string }): Promise<string | null> {
  const rows = await sql<{ id: number; slug: string; name: string; domain: string | null; my_domain: string | null; matched: number; mine: number; theirs: number }[]>`
    with mine as (
      select lower(title) as t, lower(location) as l, id from jobs
      where company_id = ${c.id} and closed_at is null and duplicate_of is null
    )
    select o.id, o.slug, o.name, o.domain, (select domain from companies where id = ${c.id}) as my_domain,
      count(distinct m.id)::int as matched,
      (select count(*)::int from mine) as mine,
      (select count(*)::int from jobs x where x.company_id = o.id and x.closed_at is null and x.duplicate_of is null) as theirs
    from mine m
    join jobs j on lower(j.title) = m.t and lower(j.location) = m.l and j.company_id <> ${c.id}
      and j.closed_at is null and j.duplicate_of is null
    join companies o on o.id = j.company_id and o.active
    group by o.id, o.slug, o.name, o.domain
    having count(distinct m.id) >= ${SAME_EMPLOYER_MIN}
    order by count(distinct m.id) desc
    limit 1`;
  const o = rows[0];
  if (!o || o.matched < SAME_EMPLOYER_SHARE * Math.min(o.mine, o.theirs)) return null;
  // Small remote-only startups can share a handful of generic titles, so the names (or web
  // domains) must agree too before two boards count as one employer.
  if (!sameEmployerName(c.name, o.name) && !(o.domain && o.my_domain && o.domain.toLowerCase() === o.my_domain.toLowerCase())) return null;
  // Keep the board with more open jobs (on a tie, the older company).
  const keepOther = o.theirs > o.mine || (o.theirs === o.mine && o.id < c.id);
  const keep = keepOther ? { id: o.id, slug: o.slug, name: o.name } : c;
  const drop = keepOther ? c : { id: o.id, slug: o.slug, name: o.name };
  const why = `same employer as ${keep.slug} (${o.matched} of its jobs also listed there)`;
  await sql`update companies set active = false, last_error = ${why} where id = ${drop.id}`;
  await sql`
    update board_candidates set status = 'dead', checked_at = now(), last_error = ${why}, next_check_at = null
    where (ats, lower(board)) in (select ats, lower(board) from companies where id = ${drop.id})`;
  // "ATOMS Careers page" + "Atoms": keep the employer's own name.
  const cleaned = cleanCompanyName(keep.name);
  const better = cleaned ? (cleaned.toLowerCase() === drop.name.trim().toLowerCase() ? drop.name.trim() : cleaned) : null;
  if (better) await sql`update companies set name = ${better} where id = ${keep.id}`;
  return `${drop.slug} switched off: ${why}`;
}

export const isTechEmployer = (tech: number, feed: number) =>
  tech >= MIN_TECH_JOBS && (tech >= MIN_TECH_ANY || (feed > 0 && tech / feed >= MIN_TECH_SHARE));
export const needsStrictTitles = (tech: number, feed: number) => feed > 0 && tech / feed < STRICT_BELOW_SHARE;
/** Closed jobs are kept this long (reposts, saved-job links, false closes), then deleted. */
const KEEP_CLOSED_DAYS = Number(process.env.KEEP_CLOSED_DAYS ?? 14);
const CONCURRENCY = Number(process.env.COLLECT_CONCURRENCY ?? 6);
/** Switch a board off after this many 404s in a row. */
const MAX_NOT_FOUND = 3;

const PALETTE = ["#b2f2bb", "#a5d8ff", "#ffd8a8", "#d0bfff", "#ffc9c9", "#99e9f2", "#c3fae8", "#ffec99", "#eebefa", "#ced4da"];
export const colorFor = (slug: string) => PALETTE[[...slug].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];

let setupDone: Promise<void> | null = null;

/** Create tables and upsert the starter company list. Runs once per server instance. */
export function ensureSetup(sql: postgres.Sql = db()): Promise<void> {
  setupDone ??= (async () => {
    // The collector can wait a little longer for the table, but never block the site for long.
    await applySchema(sql, "10s").catch((e) => console.error("schema update skipped (table busy?)", e));
    await backfillStates(sql);
    const rows = SEED_COMPANIES.map((c) => ({
      slug: c.slug,
      name: c.name,
      ats: c.ats,
      board: c.board,
      stage: c.stage ?? null,
      industry: c.industry ?? null,
      color: colorFor(c.slug),
      strict_titles: !!c.strict,
      domain: seedDomain(c.slug),
    }));
    // New companies are added; existing rows keep their state but pick up name/stage edits.
    await sql`
      insert into companies ${sql(rows, "slug", "name", "ats", "board", "stage", "industry", "color", "strict_titles", "domain")}
      on conflict (slug) do update set name = excluded.name, stage = excluded.stage, industry = excluded.industry, strict_titles = excluded.strict_titles,
        domain = excluded.domain,
        ats = excluded.ats, board = excluded.board,
        active = case when companies.ats = excluded.ats and companies.board = excluded.board then companies.active else true end
    `;
    // Staffing firms and aggregators are switched off as soon as a release names them, not at
    // their next collector visit (seed companies included).
    const live = await sql<{ id: number; name: string; board: string }[]>`select id, name, board from companies where active`;
    const off = live.filter((c) => notAnEmployer(c.board, c.name)).map((c) => c.id);
    if (off.length) await sql`update companies set active = false where id = any(${off}::int[])`;
    // Hand-picked boards that still have to pass the verifier (see SEED_CANDIDATES).
    if (SEED_CANDIDATES.length) {
      const cands = SEED_CANDIDATES.map((c) => ({ ats: c.ats, board: c.board, name: c.name, source: "seed-list" }));
      await sql`insert into board_candidates ${sql(cands, "ats", "board", "name", "source")} on conflict (ats, lower(board)) do nothing`;
    }
  })().catch((e) => {
    setupDone = null;
    throw e;
  });
  return setupDone;
}

interface CompanyRow {
  id: number;
  slug: string;
  name: string;
  ats: AtsName;
  board: string;
  open_jobs: number;
  consecutive_failures: number;
  last_error: string | null;
  strict_titles?: boolean;
  source?: string;
  domain?: string | null;
}

const ATS_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workable\.com|smartrecruiters\.com|gem\.com|rippling\.com|recruitee\.com|eightfold\.ai|amazon\.jobs|oraclecloud\.com|jobvite\.com|bamboohr\.com|icims\.com|jobvite\.com|linkedin\.com)$/i;

/** Readers that fetch one page per job, so they skip jobs we already hold (ctx.known). */
const DETAIL_READERS = new Set(["workday", "rippling", "icims", "eightfold", "oracle", "bamboohr", "jobvite", "careersite"]);

/** The company's own site, when its apply links point there (e.g. stripe.com/jobs/...). */
export function domainFromLinks(urls: string[]): string | null {
  const count = new Map<string, number>();
  for (const u of urls) {
    let host: string;
    try {
      host = new URL(u).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (ATS_HOSTS.test(host)) continue;
    host = host.replace(/^(www|careers|jobs|job|boards|apply|work|join)\./, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) continue;
    count.set(host, (count.get(host) ?? 0) + 1);
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= Math.max(1, urls.length / 2) ? best[0] : null;
}

const NAME_STOP = new Set(["inc", "llc", "ltd", "corp", "corporation", "company", "co", "the", "group", "holdings", "technologies", "technology"]);

/** Registrable part of a host: careers.us.acme.co.uk -> acme.co.uk, jobs.acme.io -> acme.io. */
export function baseDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  const n = parts.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join(".");
}

/**
 * The company's site from links and emails in its job descriptions, for boards whose
 * apply links stay on the ATS. Only a domain that looks like the company's name counts,
 * so links to eeoc.gov or a benefits provider are ignored.
 */
export function domainFromText(htmls: string[], name: string, board: string): string | null {
  const words = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !NAME_STOP.has(w));
  const keys = [words.join(""), words[0], board.toLowerCase().replace(/^eu:/, "").replace(/[^a-z0-9]/g, "")].filter((k): k is string => !!k && k.length >= 3);
  if (!keys.length) return null;
  const count = new Map<string, number>();
  const rx = /(?:https?:\/\/|@|\bwww\.)([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
  for (const html of htmls.slice(0, 40)) {
    for (const m of html.matchAll(rx)) {
      const host = m[1].toLowerCase();
      if (ATS_HOSTS.test(host)) continue;
      const d = baseDomain(host);
      const label = d.split(".")[0];
      if (!keys.some((k) => label.includes(k) || (label.length >= 4 && k.includes(label)))) continue;
      count.set(d, (count.get(d) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export interface CompanyResult {
  slug: string;
  ok: boolean;
  status: number | null;
  feed: number;
  tech: number;
  new: number;
  updated: number;
  closed: number;
  /** Postings left out because the AI already said they aren't tech (skipped_jobs). */
  skipped?: number;
  ms: number;
  error?: string;
  warning?: string;
}

/** Collect one company. Never throws: failures are recorded on the company. */
export async function collectCompany(
  c: CompanyRow,
  runId: number | null,
  sql: postgres.Sql = db(),
  fetcher?: (board: string, ctx?: FetchContext) => Promise<Posting[]>,
  opts: { refresh?: boolean; stopAt?: number } = {},
): Promise<CompanyResult> {
  const refresh = !!opts.refresh;
  const t0 = Date.now();
  const res: CompanyResult = { slug: c.slug, ok: false, status: null, feed: 0, tech: 0, new: 0, updated: 0, closed: 0, ms: 0 };
  let postings: Posting[];
  try {
    // Fetchers that read one page per job (Workday, Rippling, iCIMS, Eightfold, Oracle, BambooHR, Jobvite) skip the jobs we already hold.
    const known = DETAIL_READERS.has(c.ats) && !refresh
      ? new Set((await sql`select ats_job_id from jobs where company_id = ${c.id} and closed_at is null
                           union all select ats_job_id from skipped_jobs where company_id = ${c.id}`).map((r) => r.ats_job_id as string))
      : undefined;
    postings = await (fetcher ?? FETCHERS[c.ats])(c.board, { known, stopAt: opts.stopAt });
    res.status = 200;
  } catch (e) {
    res.status = e instanceof AtsError ? e.status : null;
    res.error = (e as Error).message.slice(0, 300);
    res.ms = Date.now() - t0;
    if (res.status === 429) {
      // Rate limited: not the board's fault. No strike; try again in a few hours.
      await sql`
        update companies set last_checked_at = now(), last_error = ${res.error},
          next_check_at = now() + ${RATE_LIMIT_RETRY_MINUTES}::int * interval '1 minute'
        where id = ${c.id}`;
      await logCheck(sql, runId, c.id, res);
      return res;
    }
    const failures = c.consecutive_failures + 1;
    // A site whose robots.txt asks bots to stay out is switched off at once.
    const deactivate = (res.status === 404 && failures >= MAX_NOT_FOUND) || /robots\.txt disallows/.test(res.error);
    await sql`
      update companies set last_checked_at = now(), consecutive_failures = ${failures}, last_error = ${res.error},
        active = ${!deactivate},
        -- back off on failing boards: 1.5 h, 3 h, 6 h ... up to a day
        next_check_at = now() + least(${HOT_MINUTES}::int * power(2, ${failures}::int - 1), 1440) * interval '1 minute'
      where id = ${c.id}`;
    await logCheck(sql, runId, c.id, res);
    return res;
  }

  // Fetchers that drop non-tech postings before returning (Workday) say how big the feed was.
  const feedSize = (postings as { feedSize?: number }).feedSize ?? postings.length;
  res.feed = feedSize;
  const now = new Date();
  const jobs: NormalizedJob[] = [];
  const seenIds = new Set<string>();
  // Still open and stored already (the fetcher didn't re-read them): left as they are.
  const unchangedIds: string[] = [];
  for (const p of postings) {
    if (seenIds.has(p.atsJobId)) continue;
    seenIds.add(p.atsJobId);
    if (p.unchanged) {
      // Not re-read, but its title is from the list: keep the title rules current, so a rule
      // change (or the company going strict) closes jobs that no longer pass.
      if (p.title && classifyFamily(p.title, p.department, { strict: !!c.strict_titles }) === null) continue;
      unchangedIds.push(p.atsJobId);
      continue;
    }
    // Someone else's job (aggregator wording) or a posting up for over a year: left out, so a
    // copy we already hold closes below.
    if (isPartnerPosting(p.html)) continue;
    const j = normalize(p, c.slug, now, { strict: !!c.strict_titles });
    if (j && !tooOld(j.postedAt, now)) jobs.push(j);
  }

  // Jobs the AI already said aren't tech (and were deleted) stay out while the posting is unchanged.
  // Not when we list the job and the AI's later reading of the same text says it is tech.
  const skips = skipRecordsOn()
    ? new Map((await sql<{ ats_job_id: string; content_hash: string; role_type: string }[]>`
        select s.ats_job_id, s.content_hash, s.role_type from skipped_jobs s
        where s.company_id = ${c.id} and not exists (
          select 1 from jobs j join job_ai a on a.job_id = j.id
          where j.company_id = s.company_id and j.ats_job_id = s.ats_job_id
            and a.content_hash = j.content_hash and a.role_type = any(${techKeep()}::text[]))`).map((r) => [r.ats_job_id, r]))
    : new Map<string, { content_hash: string; role_type: string }>();
  if (skips.size) {
    const keep = techKeep();
    const isSkipped = (id: string, hash?: string) => {
      const k = skips.get(id);
      return !!k && !keep.includes(k.role_type) && (hash == null || k.content_hash === hash);
    };
    const before = jobs.length + unchangedIds.length;
    for (let i = jobs.length - 1; i >= 0; i--) if (isSkipped(jobs[i].atsJobId, jobs[i].contentHash)) jobs.splice(i, 1);
    for (let i = unchangedIds.length - 1; i >= 0; i--) if (isSkipped(unchangedIds[i])) unchangedIds.splice(i, 1);
    res.skipped = before - jobs.length - unchangedIds.length;
  }
  res.tech = jobs.length + unchangedIds.length;

  // An empty feed for a company that had jobs is more often an API hiccup than a hiring freeze.
  // Wait for a second empty result before closing everything.
  if (postings.length === 0 && c.open_jobs >= 5 && c.last_error !== "empty feed") {
    res.ok = true;
    res.warning = "empty feed";
    res.ms = Date.now() - t0;
    await sql`update companies set last_checked_at = now(), last_error = 'empty feed', next_check_at = now() + ${HOT_MINUTES}::int * interval '1 minute' where id = ${c.id}`;
    await logCheck(sql, runId, c.id, res);
    return res;
  }

  await sql.begin(async (tx) => {
    if (jobs.length) {
      const rows = jobs.map((j) => ({
        company_id: c.id,
        ats_job_id: j.atsJobId,
        title: j.title,
        family: j.family,
        level: j.level,
        yoe: j.yoe,
        setting: j.setting,
        location: j.location,
        locations: j.locations,
        us_states: j.states,
        department: j.department,
        pay_min: j.payMin,
        pay_max: j.payMax,
        skills_must: j.skillsMust,
        skills_nice: j.skillsNice,
        skills: [...j.skillsMust, ...j.skillsNice],
        on_call: j.onCall,
        responsibilities: j.responsibilities,
        requirements: j.requirements,
        description: j.description,
        apply_url: j.applyUrl,
        posting_url: j.postingUrl,
        posted_at: j.postedAt,
        dedupe_key: j.dedupeKey,
        visa_sponsorship: j.visaSponsorship,
        employment_type: j.employmentType,
        clearance_required: j.clearanceRequired,
        content_hash: j.contentHash,
      }));
      // Insert new jobs; rewrite changed ones; re-open ones that came back. A rewrite takes the feed's
      // posted_at again; the repost step below moves it back for genuine reposts.
      for (let i = 0; i < rows.length; i += 200) {
        const batch = rows.slice(i, i + 200);
        const out = await tx`
          insert into jobs ${tx(batch)}
          on conflict (company_id, ats_job_id) do update set
            title = excluded.title, family = excluded.family, level = excluded.level, yoe = excluded.yoe,
            setting = excluded.setting, location = excluded.location, locations = excluded.locations, us_states = excluded.us_states,
            department = excluded.department, pay_min = excluded.pay_min, pay_max = excluded.pay_max,
            skills_must = excluded.skills_must, skills_nice = excluded.skills_nice, skills = excluded.skills,
            on_call = excluded.on_call, responsibilities = excluded.responsibilities, requirements = excluded.requirements,
            description = excluded.description, apply_url = excluded.apply_url, posting_url = excluded.posting_url, dedupe_key = excluded.dedupe_key,
            visa_sponsorship = excluded.visa_sponsorship, employment_type = excluded.employment_type,
            clearance_required = excluded.clearance_required,
            content_hash = excluded.content_hash, updated_at = now(), closed_at = null, posted_at = excluded.posted_at
          where jobs.content_hash <> excluded.content_hash or jobs.closed_at is not null or ${refresh}
          returning (xmax = 0) as inserted`;
        for (const r of out) r.inserted ? res.new++ : res.updated++;
      }
    }

    // Anything we hold as open that wasn't in this feed is gone: close it now.
    const ids = [...jobs.map((j) => j.atsJobId), ...unchangedIds];
    const closed = await tx`
      update jobs set closed_at = now()
      where company_id = ${c.id} and closed_at is null and not (ats_job_id = any(${ids}::text[]))
      returning id`;
    res.closed = closed.length;
    // Jobs the fetcher didn't re-read keep their old posted date: close those past the age limit too.
    const stale = await tx`
      update jobs set closed_at = now()
      where company_id = ${c.id} and closed_at is null and posted_at < now() - make_interval(days => ${MAX_POST_AGE_DAYS})
      returning id`;
    res.closed += stale.length;
    // A skipped posting that left the feed needs no record any more.
    await tx`delete from skipped_jobs where company_id = ${c.id} and not (ats_job_id = any(${[...seenIds]}::text[]))`;

    // A role taken down and put up again (old one closed within a day of the new one appearing)
    // keeps its first posted date, so a repost doesn't jump to the top of "newest". Not for roles
    // the company has open as several reqs at once: there a closed req is churn, not a repost.
    await tx`
      update jobs n set posted_at = o.first_posted
      from (
        select r.dedupe_key, min(r.posted_at) as first_posted from jobs r
        where r.company_id = ${c.id} and r.closed_at is not null
          and exists (select 1 from jobs s where s.company_id = r.company_id and s.dedupe_key = r.dedupe_key and s.id <> r.id
            and s.first_seen_at between r.closed_at - interval '1 day' and r.closed_at + interval '1 day')
        group by r.dedupe_key
      ) o
      where n.company_id = ${c.id} and n.closed_at is null and n.dedupe_key = o.dedupe_key and n.posted_at > o.first_posted
        and not exists (select 1 from jobs d where d.company_id = n.company_id and d.dedupe_key = n.dedupe_key and d.closed_at is null and d.id <> n.id)`;

    // Reposts: among open jobs with the same title + location, keep the oldest.
    await tx`
      update jobs j set duplicate_of = d.keep
      from (
        select id, case when id = min(id) over (partition by dedupe_key) then null else min(id) over (partition by dedupe_key) end as keep
        from jobs where company_id = ${c.id} and closed_at is null
      ) d
      where j.id = d.id and j.duplicate_of is distinct from d.keep`;

    // Engineering and construction firms post civil roles as plain "Engineer" titles that pass the
    // title rules. When most of a discovered company's titles have no software word, make it
    // strict and close what fails right away (the next visit would anyway).
    if (c.source === "discovered" && !c.strict_titles) {
      const open = await tx<{ id: number; title: string }[]>`
        select id, title from jobs where company_id = ${c.id} and closed_at is null`;
      if (mostlyNonSoftwareTitles(open.map((o) => o.title))) {
        c.strict_titles = true;
        await tx`update companies set strict_titles = true where id = ${c.id}`;
        const drop = open.filter((o) => !hasSoftwareSignal(o.title)).map((o) => o.id);
        if (drop.length) await tx`update jobs set closed_at = now() where id = any(${drop}::bigint[])`;
        res.tech = Math.max(0, res.tech - drop.length);
        res.closed += drop.length;
        res.warning = `mostly non-software titles: strict now, ${drop.length} closed`;
      }
    }

    if (!c.domain) {
      const domain = domainFromLinks(postings.map((p) => p.postingUrl)) ?? domainFromText(postings.map((p) => p.html), c.name, c.board);
      if (domain) await tx`update companies set domain = ${domain} where id = ${c.id} and domain is null`;
    }

    // Tier sets when we look again: big boards every run, small ones less often.
    await tx`
      update companies set last_checked_at = now(), last_ok_at = now(), consecutive_failures = 0, last_error = null,
        feed_jobs = ${feedSize}, open_jobs = x.n,
        tier = case when x.n >= ${HOT_JOBS}::int then 'hot' when x.n >= ${MIN_TECH_JOBS}::int then 'warm' else 'cold' end,
        next_check_at = now() + greatest(
          case when x.n >= ${HOT_JOBS}::int then ${HOT_MINUTES}::int when x.n >= ${MIN_TECH_JOBS}::int then ${WARM_MINUTES}::int else ${COLD_MINUTES}::int end,
          ${c.ats === "workday" ? WORKDAY_MIN_MINUTES : 0}::int) * interval '1 minute'
      from (select count(*)::int as n from jobs where company_id = ${c.id} and closed_at is null and duplicate_of is null and not ai_not_tech) x
      where id = ${c.id}`;

    // A staffing firm or aggregator by name is off whatever list it came from.
    const byName = c.source === "discovered" ? null : notAnEmployer(c.board, c.name);
    if (byName) {
      res.warning = `${byName}: switched off`;
      await tx`update companies set active = false where id = ${c.id}`;
    }
    // Discovered companies are re-judged on every check (seed companies were picked by hand).
    if (c.source === "discovered" && feedSize > 0) {
      if (!c.strict_titles && needsStrictTitles(res.tech, feedSize)) {
        await tx`update companies set strict_titles = true where id = ${c.id}`;
      }
      const notEmployer = notAnEmployer(c.board, c.name) ?? staffingFeed(postings.map((p) => p.html));
      if (notEmployer) {
        res.warning = `${notEmployer}: switched off`;
        await tx`update companies set active = false where id = ${c.id}`;
        await tx`
          update board_candidates set status = 'dead', checked_at = now(), last_error = ${notEmployer}, next_check_at = null
          where ats = ${c.ats} and lower(board) = lower(${c.board})`;
      } else if (!isTechEmployer(res.tech, feedSize)) {
        res.warning = `not a tech employer (${res.tech} of ${feedSize} jobs): switched off`;
        await tx`update companies set active = false where id = ${c.id}`;
        await tx`
          update board_candidates set status = 'few_jobs', feed_jobs = ${feedSize}, tech_jobs = ${res.tech},
            checked_at = now(), next_check_at = now() + interval '30 days'
          where ats = ${c.ats} and lower(board) = lower(${c.board})`;
      }
    }
  });

  // Two boards, one employer: switch the smaller off so each job shows once.
  if (res.tech >= SAME_EMPLOYER_MIN) {
    const merged = await mergeSameEmployer(sql, c).catch((e) => `same-employer check failed: ${(e as Error).message}`);
    if (merged) res.warning = res.warning ? `${res.warning}; ${merged}` : merged;
  }

  res.ok = true;
  res.ms = Date.now() - t0;
  await logCheck(sql, runId, c.id, res);
  return res;
}

async function logCheck(sql: postgres.Sql, runId: number | null, companyId: number, r: CompanyResult) {
  await sql`
    insert into company_checks (run_id, company_id, ok, http_status, ms, feed_jobs, tech_jobs, new_jobs, closed_jobs, error)
    values (${runId}, ${companyId}, ${r.ok}, ${r.status}, ${r.ms}, ${r.feed}, ${r.tech}, ${r.new}, ${r.closed}, ${r.error ?? r.warning ?? null})`;
}

async function acquireLock(sql: postgres.Sql, holder: string, ttlSeconds: number): Promise<boolean> {
  const rows = await sql`
    insert into locks (name, holder, expires_at) values ('collector', ${holder}, now() + ${ttlSeconds} * interval '1 second')
    on conflict (name) do update set holder = excluded.holder, expires_at = excluded.expires_at
    where locks.expires_at < now()
    returning holder`;
  return rows.length > 0;
}

const releaseLock = (sql: postgres.Sql, holder: string) => sql`delete from locks where name = 'collector' and holder = ${holder}`;

export interface RunSummary {
  runId: number | null;
  skipped?: string;
  companies: number;
  ok: number;
  failed: number;
  jobsNew: number;
  jobsUpdated: number;
  jobsClosed: number;
  /** Workday companies left for a later run (per-run cap, or Workday paused after a 429). */
  deferred?: number;
  /** Companies still due after this run ran out of time. Call again if > 0. */
  remaining: number;
  ms: number;
  failures: { slug: string; error: string }[];
}

/**
 * Check every company that is due, until the time budget runs out.
 * Safe to call often: a lease stops overlapping runs, and companies checked in
 * the last RECHECK_MINUTES are skipped.
 */
export async function runCollector(opts: { trigger: string; budgetMs: number; only?: string[]; ats?: string; force?: boolean; refresh?: boolean }): Promise<RunSummary> {
  const sql = db();
  const t0 = Date.now();
  await ensureSetup(sql);
  const holder = `${opts.trigger}-${t0}-${Math.random().toString(36).slice(2, 8)}`;
  const summary: RunSummary = { runId: null, companies: 0, ok: 0, failed: 0, jobsNew: 0, jobsUpdated: 0, jobsClosed: 0, remaining: 0, ms: 0, failures: [] };
  if (!(await acquireLock(sql, holder, Math.ceil(opts.budgetMs / 1000) + 120))) {
    summary.skipped = "another run is in progress";
    return summary;
  }
  const [run] = await sql`insert into collect_runs (trigger) values (${opts.trigger}) returning id`;
  summary.runId = Number(run.id);
  const seen = { feed: 0 };
  const done = new Set<number>();
  let workdayStarted = 0;

  const due = (limit: number) => sql<CompanyRow[]>`
    select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies
    where active
      and ${opts.only?.length ? sql`slug = any(${opts.only})` : sql`true`}
      and ${opts.ats ? sql`ats = ${opts.ats}` : sql`true`}
      and (${!!opts.force} or next_check_at is null or next_check_at <= now())
      and not (id = any(${[...done]}::int[]))
    order by next_check_at nulls first, last_checked_at nulls first
    limit ${limit}`;

  try {
    // Stop starting new companies with ~30 s left so in-flight ones can finish.
    const deadline = t0 + opts.budgetMs - 30_000;
    // Readers that make many requests (Workday) stop reading 45 s after the budget and save what
    // they have, so a call on the site ends well inside Vercel's 300 s limit even with a big
    // employer in progress (Dec 16: two calls with a 120 s budget still hit the limit).
    const stopAt = t0 + opts.budgetMs + 45_000;
    while (Date.now() < deadline) {
      const batch = await due(CONCURRENCY * 2);
      if (!batch.length) break;
      let i = 0;
      const worker = async () => {
        while (i < batch.length && Date.now() < deadline) {
          const c = batch[i++];
          done.add(c.id);
          if (c.ats === "workday" && (workdayPaused(workdayBoardHost(c.board) ?? undefined) || workdayStarted >= WORKDAY_PER_RUN)) {
            // Left due: picked up by a later run.
            summary.deferred = (summary.deferred ?? 0) + 1;
            continue;
          }
          if (c.ats === "workday") workdayStarted++;
          const r = await collectCompany(c, summary.runId, sql, undefined, { refresh: opts.refresh, stopAt }).catch((e) => ({ ...emptyResult(c.slug), error: String(e?.message ?? e) }));
          summary.companies++;
          seen.feed += r.tech;
          if (r.ok) summary.ok++;
          else {
            summary.failed++;
            summary.failures.push({ slug: r.slug, error: r.error ?? "unknown" });
          }
          summary.jobsNew += r.new;
          summary.jobsUpdated += r.updated;
          summary.jobsClosed += r.closed;
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batch.length) }, worker));
    }
    summary.remaining = (await due(1000)).length;
  } finally {
    summary.ms = Date.now() - t0;
    await sql`
      update collect_runs set finished_at = now(), companies_ok = ${summary.ok}, companies_failed = ${summary.failed},
        jobs_seen = ${seen.feed}, jobs_new = ${summary.jobsNew}, jobs_updated = ${summary.jobsUpdated},
        jobs_closed = ${summary.jobsClosed}, remaining = ${summary.remaining}
      where id = ${summary.runId}`;
    // Keep two weeks of per-company history, and closed jobs for KEEP_CLOSED_DAYS.
    await sql`delete from company_checks where checked_at < now() - interval '14 days'`;
    await sql`delete from jobs where closed_at < now() - ${KEEP_CLOSED_DAYS}::int * interval '1 day'`;
    await snapshotCompanies(sql).catch((e) => console.error("company snapshot failed", e));
    await releaseLock(sql, holder);
  }
  return summary;
}

/** Today's open-job count per company (one small row per company with open jobs), kept for 400 days. */
export async function snapshotCompanies(sql: postgres.Sql): Promise<void> {
  await sql`
    insert into company_daily (company_id, day, open_jobs)
    select c.id, (now() at time zone 'utc')::date, count(j.id)::int
    from companies c join jobs j on j.company_id = c.id and j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech
    where c.active group by c.id
    on conflict (company_id, day) do update set open_jobs = excluded.open_jobs`;
  await sql`delete from company_daily where day < (now() at time zone 'utc')::date - 400`;
}

const emptyResult = (slug: string): CompanyResult => ({ slug, ok: false, status: null, feed: 0, tech: 0, new: 0, updated: 0, closed: 0, ms: 0 });
