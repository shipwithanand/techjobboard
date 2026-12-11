// Rippling ATS public job board API (no key), the one ats.rippling.com/{board} uses:
//   GET https://api.rippling.com/platform/api/ats/v1/board/{board}/jobs
//   GET https://api.rippling.com/platform/api/ats/v1/board/{board}/jobs/{uuid}
// The list has one row per job per location and no description, so rows are grouped by
// job, filtered to tech titles (and US locations) first, and only those get a second call.
// Jobs we already hold are not read again (ctx.known): they come back as "unchanged".
import { classifyFamily } from "../classify";
import { US_ONLY, isOpenToUs } from "../location";
import { pickBand, type PayBand } from "../pay";
import { getJson, toDate, type FetchContext, type Posting } from "./types";

const API = "https://api.rippling.com/platform/api/ats/v1/board";
const MAX_DETAILS = Number(process.env.RIPPLING_MAX_DETAILS ?? 300);

export interface RpItem {
  uuid: string;
  name: string;
  department?: { id?: string; label?: string } | null;
  url: string;
  workLocation?: { id?: string; label?: string } | null;
}
export interface RpDetail {
  uuid: string;
  name: string;
  description?: { company?: string | null; role?: string | null } | null;
  workLocations?: string[] | null;
  department?: { name?: string; base_department?: string } | null;
  employmentType?: { label?: string; id?: string } | null;
  createdOn?: string | null;
  url: string;
  payRangeDetails?: { location?: string | null; currency?: string; frequency?: string; rangeStart?: number | null; rangeEnd?: number | null; isRemote?: boolean }[] | null;
  companyName?: string | null;
  board?: { companyName?: string | null } | null;
}

interface RpJob {
  uuid: string;
  name: string;
  department: string | null;
  url: string;
  locations: string[];
}

/** The board's jobs, one entry per job with all its locations. */
export async function listRippling(board: string): Promise<RpJob[]> {
  const rows = (await getJson(`${API}/${encodeURIComponent(board)}/jobs`)) as RpItem[];
  const jobs = new Map<string, RpJob>();
  for (const r of Array.isArray(rows) ? rows : []) {
    let j = jobs.get(r.uuid);
    if (!j) jobs.set(r.uuid, (j = { uuid: r.uuid, name: r.name, department: r.department?.label ?? null, url: r.url, locations: [] }));
    const loc = r.workLocation?.label?.trim();
    if (loc && !j.locations.includes(loc)) j.locations.push(loc);
  }
  return [...jobs.values()];
}

const fromList = (j: RpJob): Posting => ({
  atsJobId: j.uuid,
  title: j.name.trim(),
  html: "",
  locations: j.locations.slice(0, 6),
  department: j.department,
  workplace: null,
  postedAt: null,
  applyUrl: j.url,
  postingUrl: j.url,
  pay: null,
  employmentType: null,
});

/** Tech jobs from the list alone, no descriptions (the verifier judges boards with this). */
export async function listRipplingPostings(board: string): Promise<Posting[]> {
  const all = await listRippling(board);
  return Object.assign(all.map(fromList), { feedSize: all.length });
}

export async function fetchRippling(board: string, ctx: FetchContext = {}): Promise<Posting[]> {
  const all = await listRippling(board);
  const keep = all.filter((j) => classifyFamily(j.name, j.department) && (!US_ONLY || isOpenToUs(j.locations)));
  const out: Posting[] = [];
  const toRead: RpJob[] = [];
  for (const j of keep) {
    if (ctx.known?.has(j.uuid)) out.push({ ...fromList(j), unchanged: true });
    else toRead.push(j);
  }
  // Over the cap: the rest are read on a later run.
  const batch = toRead.slice(0, MAX_DETAILS);
  for (let i = 0; i < batch.length; i += 5) {
    const details = await Promise.all(
      batch.slice(i, i + 5).map(async (j) => {
        try {
          return mapRippling((await getJson(`${API}/${encodeURIComponent(board)}/jobs/${encodeURIComponent(j.uuid)}`)) as RpDetail, j.locations);
        } catch {
          return fromList(j); // keep it without its description
        }
      }),
    );
    out.push(...details);
  }
  return Object.assign(out, { feedSize: all.length });
}

/** The company's display name, from one job's details. */
export async function ripplingName(board: string): Promise<string | null> {
  const [first] = await listRippling(board);
  if (!first) return null;
  const d = (await getJson(`${API}/${encodeURIComponent(board)}/jobs/${encodeURIComponent(first.uuid)}`, 15_000)) as RpDetail;
  return (d.companyName ?? d.board?.companyName)?.trim() || null;
}

export function mapRippling(d: RpDetail, listLocations: string[] = []): Posting {
  const locations = [...new Set([...(d.workLocations ?? []), ...listLocations].map((s) => s?.trim()).filter(Boolean) as string[])].slice(0, 6);
  const bands: PayBand[] = (d.payRangeDetails ?? [])
    .filter((p) => p.currency === "USD" && /year/i.test(p.frequency ?? "") && p.rangeStart)
    .map((p) => ({ lo: p.rangeStart! / 1000, hi: (p.rangeEnd ?? p.rangeStart!) / 1000, label: p.location ?? "", before: "" }));
  const role = d.description?.role ?? "";
  const company = d.description?.company ?? "";
  return {
    atsJobId: d.uuid,
    title: d.name.trim(),
    html: company ? `${role}\n<h3>About the company</h3>${company}` : role,
    locations,
    department: d.department?.name ?? d.department?.base_department ?? null,
    workplace: null,
    postedAt: toDate(d.createdOn),
    applyUrl: d.url,
    postingUrl: d.url,
    pay: pickBand(bands, locations),
    employmentType: d.employmentType?.id ?? d.employmentType?.label ?? null,
  };
}
