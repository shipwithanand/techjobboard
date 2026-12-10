// Workable public jobs widget (no key): https://help.workable.com/hc/en-us/articles/115012771647
// GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true
// The same payload is served at www.workable.com/api/accounts/{account}?details=true.
// Older payloads give the location as flat fields (city/state/country); newer ones add
// a location object and a locations list. Both are read.
import type { WorkSetting } from "../../types";
import { getJson, toDate, type Posting } from "./types";

interface WorkableLocation {
  city?: string | null;
  region?: string | null;
  state?: string | null;
  state_code?: string | null;
  country?: string | null;
  country_name?: string | null;
  countryCode?: string | null;
  location_str?: string | null;
  telecommuting?: boolean;
  workplace_type?: string | null;
  hidden?: boolean;
}
export interface WorkableJob extends WorkableLocation {
  title: string;
  shortcode: string;
  code?: string;
  employment_type?: string | null;
  department?: string | null;
  url?: string;
  shortlink?: string;
  application_url?: string;
  published_on?: string;
  created_at?: string;
  description?: string;
  full_description?: string;
  location?: WorkableLocation;
  locations?: WorkableLocation[];
}

export async function fetchWorkable(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(board)}?details=true`, 40_000)) as { jobs?: WorkableJob[] };
  return (data.jobs ?? []).map((j) => mapWorkable(j, board));
}

/** The company's display name from its Workable account. */
export async function workableName(board: string): Promise<string | null> {
  const data = (await getJson(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(board)}`, 15_000)) as { name?: string };
  return data.name?.trim() || null;
}

const WORKPLACE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", onsite: "Onsite" };

function locText(l: WorkableLocation): string | null {
  if (l.hidden) return null;
  if (l.location_str?.trim()) return l.location_str.trim();
  const country = l.country_name || l.country || l.countryCode || "";
  const parts = [l.city, l.state_code || l.region || l.state, country].map((s) => s?.trim()).filter(Boolean);
  const s = [...new Set(parts)].join(", ");
  if (!s) return l.telecommuting ? "Remote" : null;
  return l.telecommuting ? `Remote - ${s}` : s;
}

export function mapWorkable(j: WorkableJob, board: string): Posting {
  const all = [...(j.locations ?? []), ...(j.location ? [j.location] : []), j];
  const locations = [...new Set(all.map(locText).filter(Boolean) as string[])].slice(0, 6);
  const wt = (j.location?.workplace_type ?? j.workplace_type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const remote = j.telecommuting || j.location?.telecommuting;
  return {
    atsJobId: j.shortcode,
    title: j.title.trim(),
    html: j.full_description ?? j.description ?? "",
    locations,
    department: j.department?.trim() || null,
    workplace: WORKPLACE[wt] ?? (remote ? "Remote" : null),
    postedAt: toDate(j.published_on ?? j.created_at),
    applyUrl: j.application_url ?? `https://apply.workable.com/${board}/j/${j.shortcode}/apply/`,
    postingUrl: j.url ?? j.shortlink ?? `https://apply.workable.com/${board}/j/${j.shortcode}/`,
    pay: null,
    employmentType: j.employment_type ?? null,
  };
}
