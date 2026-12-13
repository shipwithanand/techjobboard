// Jobvite career sites: https://jobs.jobvite.com/{company}/jobs. Our board name is "{company}".
// Jobvite has no public JSON for career sites, so we read the same HTML pages a visitor sees
// (jobs.jobvite.com has no robots.txt; we still check it):
//   GET /{company}/search?q=&l=&p=N   50 open jobs per page: id, title, location
//   GET /{company}/jobs               older sites: every job in one table, grouped by department
//   GET /{company}/job/{id}           one job; its schema.org JobPosting JSON-LD has the description
// Sites that left Jobvite redirect to Jobvite's own help page: those count as gone (404).
//
// Being polite: one shared queue (2 at a time, 700 ms apart); the list is filtered to US +
// software titles before any job page is read; job pages only for jobs we don't hold yet
// (ctx.known), at most JOBVITE_MAX_DETAILS per company per run.
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { decodeEntities } from "../text";
import { politeQueue } from "./queue";
import { robotsAllowsPath, robotsRulesFor } from "./robots";
import { AtsError, toDate, type FetchContext, type Posting } from "./types";

const ORIGIN = "https://jobs.jobvite.com";
const BOARD = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MAX_PAGES = Number(process.env.JOBVITE_MAX_PAGES ?? 40);
const MAX_DETAILS = Number(process.env.JOBVITE_MAX_DETAILS ?? 100);
const q = politeQueue({
  concurrency: Number(process.env.JOBVITE_CONCURRENCY ?? 2),
  gapMs: Number(process.env.JOBVITE_GAP_MS ?? 700),
  retryBaseMs: Number(process.env.JOBVITE_RETRY_BASE_MS ?? 10_000),
});

/** Path names on jobs.jobvite.com that are Jobvite's own pages, not companies. */
export const JOBVITE_RESERVED = new Set(["careers", "companyjobs", "support", "api", "static", "assets", "__assets__", "jobs", "job", "search", "login"]);

function checkBoard(board: string): string {
  const b = board.toLowerCase();
  if (!BOARD.test(b) || JOBVITE_RESERVED.has(b)) throw new AtsError(`not a Jobvite board name: ${board}`, 404);
  return b;
}

export interface JvListItem {
  id: string;
  title: string;
  location: string;
  department: string | null;
}

const text = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();

/** Jobs on one list page (search list or the older department tables). */
export function parseJobviteList(board: string, html: string): JvListItem[] {
  const out: JvListItem[] = [];
  const seen = new Set<string>();
  // Department headings (older table layout: <h3 class="h2">) apply to the jobs that follow them.
  const heads = [...html.matchAll(/<h3 class="h2"[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => ({ at: m.index ?? 0, name: text(m[1]) }));
  const re = new RegExp(`href="/${board}/job/([A-Za-z0-9]+)"[^>]*>([\\s\\S]*?)</a>([\\s\\S]*?)(?=href="/${board}/job/|</ul>|</table>|$)`, "gi");
  for (const m of html.matchAll(re)) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const loc = /jv-job-list-location"[^>]*>([\s\S]*?)<\/(?:p|td|div)>/i.exec(m[3]);
    const at = m.index ?? 0;
    const head = heads.filter((h) => h.at < at).pop();
    out.push({ id, title: text(m[2]), location: loc ? text(loc[1]) : "", department: head?.name || null });
  }
  return out;
}

const US_STATE = /^(A[KLRZS]|C[AOT]|D[CE]|FL|G[AU]|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AIT]|W[AIVY]|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|district of columbia|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)$/i;

/** "Remote, United States" / "Aliso Viejo, California" -> text, US or not (null = can't tell), remote. */
export function jobviteLocation(raw: string): { text: string; us: boolean | null; remote: boolean } {
  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  const remote = parts.some((p) => /^remote$/i.test(p)) || /\bremote\b/i.test(raw);
  const last = parts.at(-1) ?? "";
  const country = /^(united states( of america)?|usa|us)$/i.test(last);
  const us = !last ? null : country || US_STATE.test(last) ? true : /^(multiple locations|various|tbd)$/i.test(last) ? null : false;
  const place = parts.filter((p) => !/^remote$/i.test(p) && !/^(united states( of america)?|usa|us)$/i.test(p));
  const where = us ? [...place, "USA"].join(", ") : parts.filter((p) => !/^remote$/i.test(p)).join(", ");
  return { text: remote ? (where ? `Remote - ${where}` : "Remote") : where, us, remote };
}

async function page(path: string): Promise<string> {
  const html = (await q.get(`${ORIGIN}${path}`, true, "text/html")) as string;
  // Gone boards land on Jobvite's help page (www.jobvite.com) or an error page without the career-site markup.
  if (!/class="jv-page/.test(html)) throw new AtsError(`no Jobvite career site at ${path}`, 404);
  return html;
}

export async function listJobvite(board: string): Promise<{ items: JvListItem[]; total: number }> {
  const b = checkBoard(board);
  const rules = await robotsRulesFor(ORIGIN);
  if (!robotsAllowsPath(rules, `/${b}/search`) || !robotsAllowsPath(rules, `/${b}/job/x`)) throw new AtsError("robots.txt disallows Jobvite career sites", 403);
  const items: JvListItem[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (let p = 0; p < MAX_PAGES; p++) {
    const html = await page(`/${b}/search?q=&l=&p=${p}`);
    const found = parseJobviteList(b, html).filter((j) => !seen.has(j.id));
    for (const j of found) seen.add(j.id);
    items.push(...found);
    total = Number(/\d+\s*[-–]\s*\d+\s+of\s+(\d+)/.exec(html)?.[1] ?? items.length);
    if (!found.length || !/jv-pagination-next/.test(html) || items.length >= total) break;
  }
  if (!items.length) {
    // Older sites list everything on /jobs (department tables) and show only a search box on /search.
    const html = await page(`/${b}/jobs`);
    items.push(...parseJobviteList(b, html));
    total = items.length;
  }
  return { items, total: Math.max(total, items.length) };
}

export interface JvLd {
  title?: string;
  description?: string;
  datePosted?: string;
  employmentType?: string | string[];
  industry?: string;
  jobLocation?: { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }[] | { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } };
}

export function parseJobviteJob(html: string): JvLd | null {
  for (const m of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const o = JSON.parse(m[1]) as JvLd & { "@type"?: string };
      if (o["@type"] === "JobPosting") return o;
    } catch {
      // not JSON: skip
    }
  }
  return null;
}

export function mapJobvite(board: string, j: JvListItem, d: JvLd | null): Posting {
  const locs = d?.jobLocation ? (Array.isArray(d.jobLocation) ? d.jobLocation : [d.jobLocation]) : [];
  const ldPlaces = locs
    .map((l) => [l.address?.addressLocality, l.address?.addressRegion, l.address?.addressCountry].filter((x) => x?.trim()).join(", "))
    .filter(Boolean);
  const listLoc = jobviteLocation(j.location);
  const places = (ldPlaces.length ? ldPlaces : [j.location]).map((p) => jobviteLocation(p).text).filter(Boolean);
  if (listLoc.remote) for (let i = 0; i < places.length; i++) if (!places[i].startsWith("Remote")) places[i] = `Remote - ${places[i]}`;
  const url = `${ORIGIN}/${board}/job/${j.id}`;
  const et = d?.employmentType;
  return {
    atsJobId: j.id,
    title: decodeEntities(d?.title?.trim() || j.title),
    html: d?.description ?? "",
    locations: [...new Set(places)],
    department: j.department ?? d?.industry ?? null,
    workplace: listLoc.remote ? "Remote" : null,
    postedAt: toDate(d?.datePosted),
    applyUrl: `${url}/apply`,
    postingUrl: url,
    pay: null,
    employmentType: (Array.isArray(et) ? et[0] : et) || null,
  };
}

const keepUs = (j: JvListItem) => !US_ONLY || jobviteLocation(j.location).us !== false;

/** The list alone (no job pages): for the verifier. */
export async function listJobvitePostings(board: string): Promise<Posting[]> {
  const b = checkBoard(board);
  const { items, total } = await listJobvite(b);
  return Object.assign(items.filter(keepUs).map((j) => mapJobvite(b, j, null)), { feedSize: total });
}

export async function fetchJobvite(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const b = checkBoard(board);
  const { items, total } = await listJobvite(b);
  const known = ctx.known ?? new Set<string>();
  const keep = items.filter((j) => keepUs(j) && classifyFamily(j.title, j.department));
  const out: Posting[] = keep.filter((j) => known.has(j.id)).map((j) => ({ ...mapJobvite(b, j, null), unchanged: true }));
  const todo = keep.filter((j) => !known.has(j.id)).slice(0, MAX_DETAILS);
  await Promise.all(
    todo.map(async (j) => {
      try {
        const d = parseJobviteJob(await page(`/${b}/job/${j.id}`));
        if (d) out.push(mapJobvite(b, j, d));
      } catch {
        // Skipped this run (never stored, so not closed); tried again next run.
      }
    }),
  );
  return Object.assign(out, { feedSize: total });
}

/** The company's name from the career site header ("Egnyte Careers" -> "Egnyte"). */
export function jobviteNameFromHtml(html: string): string | null {
  const h = /class="jv-logo"[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const raw = h ? text(h[1]) : text(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  const name = raw.replace(/\s*[-|–:]?\s*(careers?|jobs?|job openings|open positions)\s*$/i, "").replace(/^(careers?|jobs?)\s+(at|with)\s+/i, "").trim();
  return name && name.length <= 60 && name.split(" ").length <= 6 && !/^(jobvite|careers?|jobs?|home)\b/i.test(name) ? name : null;
}

export async function jobviteName(board: string): Promise<string | null> {
  try {
    return jobviteNameFromHtml(await page(`/${checkBoard(board)}/jobs`));
  } catch {
    return null;
  }
}
