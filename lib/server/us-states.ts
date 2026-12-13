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
