// Oracle Recruiting Cloud career sites ("Candidate Experience"):
//   https://{pod}.fa.{dc}.oraclecloud.com/hcmUI/CandidateExperience/en/sites/{site}
// Our board name is "{host}|{site}", e.g. "abcd.fa.us2.oraclecloud.com|CX_1".
//
// The career site reads Oracle's documented public REST resources (no login; the hosts have
// no robots.txt, which we still check):
//   GET /hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true
//       &expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber={site},limit=N,offset=M,sortBy=POSTING_DATES_DESC
//       open jobs: id, title, posted date, locations (short description only)
//   GET /hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?onlyData=true&expand=all
//       &finder=ById;Id="{id}",siteNumber={site}
//       one job with its full description
// https://docs.oracle.com/en/cloud/saas/human-resources/farws/op-recruitingcejobrequisitions-get.html
//
// Being polite: one shared queue (2 at a time, 600 ms apart); the list is filtered to US +
// software titles before any description is read; descriptions only for jobs we don't hold
// yet (ctx.known), at most ORACLE_MAX_DETAILS per company per run.
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { politeQueue } from "./queue";
import { robotsAllowsPath, robotsRulesFor } from "./robots";
import { AtsError, toDate, type FetchContext, type Posting } from "./types";

const PAGE = Number(process.env.ORACLE_PAGE ?? 100);
const MAX_LIST = Number(process.env.ORACLE_MAX_LIST ?? 5000);
const MAX_DETAILS = Number(process.env.ORACLE_MAX_DETAILS ?? 100);
const q = politeQueue({
  concurrency: Number(process.env.ORACLE_CONCURRENCY ?? 2),
  gapMs: Number(process.env.ORACLE_GAP_MS ?? 600),
  retryBaseMs: Number(process.env.ORACLE_RETRY_BASE_MS ?? 10_000),
});

const HOST = /^[a-z0-9-]+\.fa(\.[a-z0-9-]+)?\.oraclecloud\.com$/;
const SITE = /^[A-Za-z0-9_-]{1,40}$/;

export interface OrBoard {
  host: string;
  site: string;
}

export function parseOracleBoard(board: string): OrBoard | null {
  const [h, site] = board.split("|");
  const host = (h ?? "").toLowerCase();
  if (!HOST.test(host) || !site || !SITE.test(site)) return null;
  return { host, site };
}

const API = (b: OrBoard) => `https://${b.host}/hcmRestApi/resources/latest`;
export const oracleJobUrl = (b: OrBoard, id: string) => `https://${b.host}/hcmUI/CandidateExperience/en/sites/${b.site}/job/${id}`;

export interface OrListItem {
  Id: string | number;
  Title: string;
  PostedDate?: string | null;
  PrimaryLocation?: string | null;
  PrimaryLocationCountry?: string | null;
  WorkplaceType?: string | null;
  WorkplaceTypeCode?: string | null;
  JobFamily?: string | null;
  JobFunction?: string | null;
  ShortDescriptionStr?: string | null;
  secondaryLocations?: { Name?: string | null; CountryCode?: string | null }[] | null;
}

export interface OrDetail extends OrListItem {
  ExternalDescriptionStr?: string | null;
  ExternalResponsibilitiesStr?: string | null;
  ExternalQualificationsStr?: string | null;
  CorporateDescriptionStr?: string | null;
  ExternalPostedStartDate?: string | null;
  JobSchedule?: string | null;
  JobType?: string | null;
  Organization?: string | null;
}

async function checkRobots(b: OrBoard): Promise<void> {
  const rules = await robotsRulesFor(`https://${b.host}`);
  if (!robotsAllowsPath(rules, "/hcmRestApi/resources/latest/recruitingCEJobRequisitions") || !robotsAllowsPath(rules, `/hcmUI/CandidateExperience/en/sites/${b.site}`)) {
    throw new AtsError(`robots.txt disallows the career site on ${b.host}`, 403);
  }
}

const isUs = (j: OrListItem) =>
  j.PrimaryLocationCountry === "US" || (j.secondaryLocations ?? []).some((l) => l.CountryCode === "US") || /\bunited states\b/i.test(j.PrimaryLocation ?? "");

export async function listOracle(board: string): Promise<{ items: OrListItem[]; total: number; truncated: boolean }> {
  const b = parseOracleBoard(board);
  if (!b) throw new AtsError(`bad Oracle board "${board}"`, 404);
  await checkRobots(b);
  const items: OrListItem[] = [];
  let total = 0;
  for (let offset = 0; offset < MAX_LIST; ) {
    const finder = `findReqs;siteNumber=${b.site},facetsList=NONE,limit=${PAGE},offset=${offset},sortBy=POSTING_DATES_DESC`;
    const r = (await q.get(`${API(b)}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`)) as {
      items?: { TotalJobsCount?: number; requisitionList?: OrListItem[] }[];
    };
    const page = r.items?.[0];
    if (!page) throw new AtsError("no job list in Oracle answer", 404);
    total = Number(page.TotalJobsCount ?? 0);
    const list = page.requisitionList ?? [];
    items.push(...list);
    offset += list.length;
    if (!list.length || offset >= total) break;
  }
  return { items, total, truncated: items.length < total };
}

const WORK: Record<string, WorkSetting> = { ORA_REMOTE: "Remote", ORA_HYBRID: "Hybrid", ORA_ON_SITE: "Onsite", ORA_ONSITE: "Onsite" };

function workplace(j: OrListItem): WorkSetting | null {
  if (j.WorkplaceTypeCode && WORK[j.WorkplaceTypeCode]) return WORK[j.WorkplaceTypeCode];
  const t = (j.WorkplaceType ?? "").toLowerCase();
  return /remote/.test(t) ? "Remote" : /hybrid/.test(t) ? "Hybrid" : /on.?site/.test(t) ? "Onsite" : null;
}

export function mapOracle(b: OrBoard, j: OrListItem, d: OrDetail | null): Posting {
  const x: OrDetail = { ...j, ...(d ?? {}) };
  const locs = [x.PrimaryLocation, ...(x.secondaryLocations ?? []).map((l) => l.Name)].filter((l): l is string => !!l?.trim());
  const html = d
    ? [x.ExternalDescriptionStr, x.ExternalResponsibilitiesStr && `<h3>Responsibilities</h3>${x.ExternalResponsibilitiesStr}`, x.ExternalQualificationsStr && `<h3>Qualifications</h3>${x.ExternalQualificationsStr}`]
        .filter(Boolean)
        .join("\n")
    : "";
  const url = oracleJobUrl(b, String(x.Id));
  return {
    atsJobId: String(x.Id),
    title: x.Title.trim(),
    html,
    locations: [...new Set(locs)],
    department: x.JobFamily ?? x.JobFunction ?? null,
    workplace: workplace(x),
    postedAt: toDate(x.PostedDate ?? x.ExternalPostedStartDate),
    applyUrl: url,
    postingUrl: url,
    pay: null,
    employmentType: x.JobSchedule ?? x.JobType ?? null,
  };
}

/** The list alone (no descriptions): for the verifier. */
export async function listOraclePostings(board: string): Promise<Posting[]> {
  const b = parseOracleBoard(board)!;
  const { items, total } = await listOracle(board);
  return Object.assign(
    items.filter((j) => !US_ONLY || isUs(j)).map((j) => mapOracle(b, j, null)),
    { feedSize: Math.max(total, items.length) },
  );
}

export async function fetchOracle(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const b = parseOracleBoard(board);
  if (!b) throw new AtsError(`bad Oracle board "${board}"`, 404);
  const { items, total, truncated } = await listOracle(board);
  const known = ctx.known ?? new Set<string>();
  const keep = items.filter((j) => (!US_ONLY || isUs(j)) && classifyFamily(j.Title, j.JobFamily ?? null));
  const out: Posting[] = keep.filter((j) => known.has(String(j.Id))).map((j) => ({ ...mapOracle(b, j, null), unchanged: true }));
  if (truncated) {
    const listed = new Set(items.map((j) => String(j.Id)));
    for (const id of known) if (!listed.has(id)) out.push({ ...UNSEEN, atsJobId: id, unchanged: true });
  }
  const todo = keep.filter((j) => !known.has(String(j.Id))).slice(0, MAX_DETAILS);
  await Promise.all(
    todo.map(async (j) => {
      try {
        const finder = `ById;Id="${j.Id}",siteNumber=${b.site}`;
        const r = (await q.get(`${API(b)}/recruitingCEJobRequisitionDetails?onlyData=true&expand=all&finder=${encodeURIComponent(finder)}`)) as { items?: OrDetail[] };
        const d = r.items?.[0];
        if (d) out.push(mapOracle(b, j, d));
      } catch {
        // Skipped this run (never stored, so not closed); tried again next run.
      }
    }),
  );
  return Object.assign(out, { feedSize: Math.max(total, items.length) });
}

const UNSEEN: Posting = { atsJobId: "", title: "", html: "", locations: [], department: null, workplace: null, postedAt: null, applyUrl: "", postingUrl: "", pay: null, employmentType: null };

const GENERIC_TITLE = /^(careers?|jobs?|candidate experience( site)?|job search|search jobs|home|oracle)$/i;

/** The employer's name from the career site's page title, when it has one. */
export async function oracleName(board: string): Promise<string | null> {
  const b = parseOracleBoard(board);
  if (!b) return null;
  const html = (await q.get(`https://${b.host}/hcmUI/CandidateExperience/en/sites/${b.site}`, true, "text/html")) as string;
  const t = /<title>([^<]{2,120})<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const name = t.replace(/\s*[-|–:]\s*(careers?|jobs?|job search|candidate experience).*$/i, "").replace(/^(careers?|jobs?)\s+(at|with)\s+/i, "").trim();
  return name && !GENERIC_TITLE.test(name) ? name : null;
}
