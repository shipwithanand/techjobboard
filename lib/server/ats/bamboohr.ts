// BambooHR career sites: https://{company}.bamboohr.com/careers. Our board name is the
// subdomain. The careers page reads two public JSON endpoints (robots.txt allows everything):
//   GET /careers/list          every open job: id, title, department, location (no description)
//   GET /careers/{id}/detail   one job with its description and posted date
//
// Being polite: robots.txt is checked; one shared queue (2 at a time, 500 ms apart); the list
// is filtered to US + software titles before any description is read; descriptions only for
// jobs we don't hold yet (ctx.known), at most BAMBOOHR_MAX_DETAILS per company per run.
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { politeQueue } from "./queue";
import { robotsAllowsPath, robotsRulesFor } from "./robots";
import { AtsError, toDate, type FetchContext, type Posting } from "./types";

const BOARD = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MAX_DETAILS = Number(process.env.BAMBOOHR_MAX_DETAILS ?? 100);
const q = politeQueue({
  concurrency: Number(process.env.BAMBOOHR_CONCURRENCY ?? 2),
  gapMs: Number(process.env.BAMBOOHR_GAP_MS ?? 500),
  retryBaseMs: Number(process.env.BAMBOOHR_RETRY_BASE_MS ?? 10_000),
});

export const bamboohrHost = (board: string) => `https://${board}.bamboohr.com`;

function checkBoard(board: string): string {
  const b = board.toLowerCase();
  if (!BOARD.test(b)) throw new AtsError(`not a BambooHR board name: ${board}`, 404);
  return b;
}

export interface BhListItem {
  id: string | number;
  jobOpeningName: string;
  departmentLabel?: string | null;
  employmentStatusLabel?: string | null;
  location?: { city?: string | null; state?: string | null } | null;
  atsLocation?: { country?: string | null; state?: string | null; province?: string | null; city?: string | null } | null;
  isRemote?: boolean | null;
  /** "0" on site, "1" remote, "2" hybrid. */
  locationType?: string | null;
}

export interface BhDetail {
  jobOpeningShareUrl?: string | null;
  jobOpeningName?: string | null;
  jobOpeningStatus?: string | null;
  departmentLabel?: string | null;
  employmentStatusLabel?: string | null;
  location?: { city?: string | null; state?: string | null; addressCountry?: string | null } | null;
  atsLocation?: { country?: string | null; state?: string | null; city?: string | null } | null;
  description?: string | null;
  compensation?: string | null;
  datePosted?: string | null;
  locationType?: string | null;
}

const US_STATES = /^(A[KLRZS]|C[AOT]|D[CE]|FL|G[AU]|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AIT]|W[AIVY])$/;
const STATE_NAMES = /^(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|district of columbia|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)$/i;

/** "Austin, Texas, USA" style text, and whether the job is in the US (null = can't tell). */
export function bamboohrLocation(j: Pick<BhListItem, "location" | "atsLocation" | "locationType" | "isRemote">): { text: string; us: boolean | null; remote: boolean } {
  const city = (j.atsLocation?.city || j.location?.city || "").trim();
  const state = (j.atsLocation?.state || j.location?.state || "").trim();
  const country = (j.atsLocation?.country || "").trim();
  const remote = j.locationType === "1" || j.isRemote === true || /^remote$/i.test(city);
  const stateUs = !!state && (US_STATES.test(state) || STATE_NAMES.test(state));
  const us = country ? /^(united states|usa|us)$/i.test(country) : state ? stateUs : null;
  const parts = [/^remote$/i.test(city) ? "" : city, state, us ? "USA" : country].filter(Boolean);
  const place = parts.join(", ");
  return { text: remote ? (place ? `Remote - ${place}` : "Remote") : place, us, remote };
}

async function checkRobots(board: string): Promise<void> {
  const rules = await robotsRulesFor(bamboohrHost(board));
  if (!robotsAllowsPath(rules, "/careers/list") || !robotsAllowsPath(rules, "/careers/1/detail")) {
    throw new AtsError(`robots.txt disallows the careers pages on ${board}.bamboohr.com`, 403);
  }
}

export async function listBamboohr(board: string): Promise<BhListItem[]> {
  const b = checkBoard(board);
  await checkRobots(b);
  const r = (await q.get(`${bamboohrHost(b)}/careers/list`)) as { result?: BhListItem[] };
  if (!Array.isArray(r?.result)) throw new AtsError("no job list in BambooHR answer", 404);
  return r.result;
}

const WORK: Record<string, WorkSetting> = { "0": "Onsite", "1": "Remote", "2": "Hybrid" };

export function mapBamboohr(board: string, j: BhListItem, d: BhDetail | null): Posting {
  const loc = bamboohrLocation({ ...j, ...(d ?? {}), location: d?.location ?? j.location, atsLocation: d?.atsLocation ?? j.atsLocation } as BhListItem);
  const url = d?.jobOpeningShareUrl || `${bamboohrHost(board)}/careers/${j.id}`;
  const html = [d?.description ?? "", d?.compensation ? `<p>Compensation: ${d.compensation}</p>` : ""].filter(Boolean).join("\n");
  return {
    atsJobId: String(j.id),
    title: (d?.jobOpeningName ?? j.jobOpeningName).trim(),
    html,
    locations: loc.text ? [loc.text] : [],
    department: d?.departmentLabel ?? j.departmentLabel ?? null,
    workplace: WORK[String(d?.locationType ?? j.locationType ?? "")] ?? (loc.remote ? "Remote" : null),
    postedAt: toDate(d?.datePosted),
    applyUrl: url,
    postingUrl: url,
    pay: null,
    employmentType: d?.employmentStatusLabel ?? j.employmentStatusLabel ?? null,
  };
}

/** Could this list item be a US software job? Only those get their description read. */
function worth(j: BhListItem, usOnly: boolean): boolean {
  if (!classifyFamily(j.jobOpeningName, j.departmentLabel ?? null)) return false;
  return !usOnly || bamboohrLocation(j).us !== false;
}

/** The list alone (no descriptions): for the verifier. */
export async function listBamboohrPostings(board: string): Promise<Posting[]> {
  const b = checkBoard(board);
  const items = await listBamboohr(b);
  return Object.assign(
    items.filter((j) => !US_ONLY || bamboohrLocation(j).us !== false).map((j) => mapBamboohr(b, j, null)),
    { feedSize: items.length },
  );
}

export async function fetchBamboohr(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const b = checkBoard(board);
  const items = await listBamboohr(b);
  const known = ctx.known ?? new Set<string>();
  const keep = items.filter((j) => worth(j, US_ONLY));
  const out: Posting[] = keep.filter((j) => known.has(String(j.id))).map((j) => ({ ...mapBamboohr(b, j, null), unchanged: true }));
  const todo = keep.filter((j) => !known.has(String(j.id))).slice(0, MAX_DETAILS);
  await Promise.all(
    todo.map(async (j) => {
      try {
        const r = (await q.get(`${bamboohrHost(b)}/careers/${encodeURIComponent(String(j.id))}/detail`)) as { result?: { jobOpening?: BhDetail } };
        const d = r.result?.jobOpening;
        if (d && (!d.jobOpeningStatus || /open/i.test(d.jobOpeningStatus))) out.push(mapBamboohr(b, j, d));
      } catch {
        // Skipped this run (never stored, so not closed); tried again next run.
      }
    }),
  );
  return Object.assign(out, { feedSize: items.length });
}
