// "Jobs near you": the newest jobs in one US state, its top cities, and job counts for every state.
import { emptyFilters } from "../filters";
import { SAMPLE } from "../sample-data";
import type { Job } from "../types";
import { hasDb, readyDb } from "./db";
import { searchJobs } from "./jobs";
import { placesOf, statesFor } from "./us-states";

export interface NearResult {
  state: string;
  total: number;
  jobs: Job[];
  /** Up to 3 cities with the most open jobs in the state. */
  cities: { name: string; count: number }[];
  /** Open jobs per state code, for the state picker. */
  counts: Record<string, number>;
}

const topCities = (locLists: string[][], state: string) => {
  const n = new Map<string, number>();
  for (const locs of locLists) {
    // Count each job once per city.
    const cities = new Set(placesOf(locs).filter((p) => p.state === state && p.city).map((p) => p.city as string));
    for (const c of cities) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count }));
};

export async function nearJobs(state: string, limit = 4): Promise<NearResult> {
  const found = await searchJobs({ filters: { ...emptyFilters(), state }, hidden: [], sort: "new", limit, offset: 0 });
  if (!hasDb()) {
    const counts: Record<string, number> = {};
    for (const j of SAMPLE) for (const s of statesFor([j.location])) counts[s] = (counts[s] ?? 0) + 1;
    return { state, total: found.total, jobs: found.jobs, cities: topCities(SAMPLE.map((j) => [j.location]), state), counts };
  }
  const sql = await readyDb();
  const live = sql`j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active`;
  const [locs, countRows] = await Promise.all([
    sql<{ locations: string[] }[]>`select j.locations from jobs j join companies c on c.id = j.company_id where ${live} and j.us_states @> ${[state]}::text[] limit 5000`,
    sql<{ s: string; n: number }[]>`select s, count(*)::int as n from jobs j join companies c on c.id = j.company_id, unnest(j.us_states) s where ${live} group by s`,
  ]);
  return {
    state,
    total: found.total,
    jobs: found.jobs,
    cities: topCities(locs.map((r) => r.locations), state),
    counts: Object.fromEntries(countRows.map((r) => [r.s, r.n])),
  };
}
