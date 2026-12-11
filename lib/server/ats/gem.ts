// Gem public job board API (no key; same shape as Greenhouse's):
// GET https://api.gem.com/job_board/v0/{board}/job_posts/
// Boards live at jobs.gem.com/{board}. Many venture-backed startups hire through Gem.
import type { WorkSetting } from "../../types";
import { getJson, toDate, type Posting } from "./types";

export interface GemJob {
  id: string;
  title: string;
  absolute_url: string;
  content?: string;
  departments?: { name?: string }[];
  offices?: { name?: string; location?: { name?: string } | null }[];
  location?: { name?: string } | null;
  location_type?: string | null;
  employment_type?: string | null;
  first_published_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export async function fetchGem(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://api.gem.com/job_board/v0/${encodeURIComponent(board)}/job_posts/`)) as GemJob[] | { job_posts?: GemJob[] };
  const jobs = Array.isArray(data) ? data : (data.job_posts ?? []);
  return jobs.map(mapGem);
}

const WORKPLACE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", inoffice: "Onsite", onsite: "Onsite" };

export function mapGem(j: GemJob): Posting {
  // Office names are the specific ones ("San Francisco (On-Site)", "Remote - US"); the location
  // names are often just the country ("United States") or empty.
  const names = [...(j.offices ?? []).flatMap((o) => [o.name, o.location?.name]), j.location?.name].map((s) => s?.trim()).filter(Boolean) as string[];
  let locations = [...new Set(names)];
  // A bare "REMOTE" next to "Remote - Canada" would make a Canada-only job look open to the US.
  if (locations.length > 1) locations = locations.filter((l) => !/^\s*(remote|anywhere)\s*$/i.test(l));
  locations = locations.slice(0, 6);
  const wt = (j.location_type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return {
    atsJobId: j.id,
    title: j.title.trim(),
    html: j.content ?? "",
    locations,
    department: j.departments?.[0]?.name?.trim() || null,
    workplace: WORKPLACE[wt] ?? null,
    postedAt: toDate(j.first_published_at) ?? toDate(j.created_at),
    // The Gem posting page has the apply form on it.
    applyUrl: j.absolute_url,
    postingUrl: j.absolute_url,
    pay: null,
    employmentType: j.employment_type ?? null,
  };
}
