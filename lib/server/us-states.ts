// Which US states a job is in, read from its location list. Fills jobs.states for the
// "Near me" filter and the home page's "Jobs near you" box.
import { isStateCode } from "../us-states";
import { parsePlace } from "./job-posting";

// Workday style "US-TX-Austin" / "USA - CA - San Jose" -> "Austin, TX".
const COUNTRY_STATE_CITY = /^\s*(?:US|USA)\s*-\s*([A-Z]{2})\s*-\s*(.+)$/;

/** Each location as city + state, when it names a US state (or a big city we know). */
export function placesOf(locations: string[]): { city: string | null; state: string }[] {
  const out: { city: string | null; state: string }[] = [];
  for (const raw of locations) {
    const m = raw.match(COUNTRY_STATE_CITY);
    const p = parsePlace(m ? `${m[2]}, ${m[1]}` : raw);
    if (p?.state && isStateCode(p.state)) out.push({ city: p.city, state: p.state });
  }
  return out;
}

/** State codes a job is in, sorted, no repeats. A remote job with no state named gets none. */
export function statesFor(locations: string[]): string[] {
  return [...new Set(placesOf(locations).map((p) => p.state))].sort();
}

type Sql = import("postgres").Sql;

/**
 * Fill jobs.states for open jobs that don't have it yet (rows from before the column existed).
 * Cheap once done: it only reads rows where us_states is null. Safe to run from several places at once.
 */
export async function backfillStates(sql: Sql): Promise<number> {
  let done = 0;
  for (;;) {
    const rows = await sql<{ id: string; locations: string[] }[]>`
      select id, locations from jobs where us_states is null and closed_at is null limit 2000`;
    if (!rows.length) return done;
    const ids = rows.map((r) => r.id);
    // One text per row ("TX,CA" or ""), split back into an array in SQL.
    const vals = rows.map((r) => statesFor(r.locations).join(","));
    await sql`
      update jobs j set us_states = case when v.s = '' then '{}'::text[] else string_to_array(v.s, ',') end
      from unnest(${ids}::bigint[], ${vals}::text[]) as v(id, s)
      where j.id = v.id`;
    done += rows.length;
  }
}
