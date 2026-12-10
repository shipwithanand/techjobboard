// Is a job open to people in the US? Used to keep the site US-only for now
// (US_ONLY=0 turns the check off when we expand to other countries).
const STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho",
  "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
  "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina",
  "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas",
  "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming", "District of Columbia", "Puerto Rico",
];
const ABBR = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|PR";
// Big US tech cities that ATSs often list without a state.
const CITIES = [
  "San Francisco", "SF Bay Area", "Bay Area", "Silicon Valley", "Palo Alto", "Mountain View", "Menlo Park", "Sunnyvale", "San Jose", "Santa Clara",
  "Redwood City", "San Mateo", "Oakland", "Berkeley", "Los Angeles", "Santa Monica", "San Diego", "Irvine", "Seattle", "Bellevue", "Redmond",
  "Kirkland", "Portland", "New York City", "NYC", "Brooklyn", "Manhattan", "Boston", "Cambridge, MA", "Chicago", "Austin", "Dallas", "Houston",
  "Denver", "Boulder", "Atlanta", "Miami", "Philadelphia", "Pittsburgh", "Washington DC", "Washington, D.C.", "Arlington", "Raleigh", "Durham",
  "Salt Lake City", "Lehi", "Phoenix", "Nashville", "Minneapolis", "Detroit", "Columbus", "Madison", "Ann Arbor",
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const US_WORDS = new RegExp(`\\b(United States|USA|U\\.S\\.A?\\.?|North America|Americas|${STATES.map(esc).join("|")}|${CITIES.map(esc).join("|")})\\b`, "i");
const US_CODE = new RegExp(`(^|[\\s,(/|-])(US|${ABBR})($|[\\s,)/|-])`); // case-sensitive: "Austin, TX", "Remote - US"
const NOT_US_AMERICA = /\b(latin|south|central) america|latam\b/i;
// "Remote", "Anywhere", "Remote (Global)": no country named, so open to the US.
const GLOBAL = /^\s*(remote|anywhere|worldwide|global|distributed|work from home|wfh|fully remote)\s*([-,(/]\s*(remote|global|worldwide|anywhere|flexible)?\s*\)?)?\s*$/i;

export function isUsLocation(loc: string): boolean {
  if (GLOBAL.test(loc)) return true;
  if (NOT_US_AMERICA.test(loc) && !/\b(United States|USA|U\.S\.)\b/i.test(loc)) return false;
  // "Georgia" alone is ambiguous with the country, as is "CA" with Canada; both count as US here.
  return US_WORDS.test(loc) || US_CODE.test(loc);
}

/** Keep a job when any of its locations is in the US. A job that lists no location is kept: we can't tell. */
export function isOpenToUs(locations: string[]): boolean {
  return !locations.length || locations.some(isUsLocation);
}

export const US_ONLY = process.env.US_ONLY !== "0";

// Values some ATS setups leave in the location field: "N/A", "PERM - N/A", "Location Place Holder", "TBD".
const PLACEHOLDER = /^\s*(?:[a-z]+\s*-\s*)?(?:n\/?a|none|tbd|tba|location\s*place\s*-?\s*holder|placeholder|various|multiple locations?|see (?:description|below)|-+)\s*$/i;

/**
 * Locations to store and show: placeholders dropped, duplicates removed, and (US-only)
 * US locations first, so "Remote - Canada +2" shows as "Remote - US +2".
 */
export function cleanLocations(locations: string[], usFirst = US_ONLY): string[] {
  const seen = new Set<string>();
  const out = locations.map((l) => l.trim()).filter((l) => l && !PLACEHOLDER.test(l) && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()));
  if (!usFirst) return out;
  return [...out.filter(isUsLocation), ...out.filter((l) => !isUsLocation(l))];
}
