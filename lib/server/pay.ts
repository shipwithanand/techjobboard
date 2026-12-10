// Yearly USD pay band (in thousands) for a job.
//
// Postings often list several bands. We used to merge all of them into one span,
// which turned "base $151k–$189k, OTE $303k–$378k" into "$151k–$378k". Now:
//   1. drop numbers that aren't pay (deal sizes, funding), other currencies, hourly/monthly;
//   2. drop OTE / commission / variable bands when a base band is listed too;
//   3. if a band is labeled with the job's own location, use that band;
//   4. otherwise merge what's left (location zones or levels the job really spans).

export interface PayBand {
  lo: number; // thousands
  hi: number;
  /** Text that names this band, such as "Zone 1 (Menlo Park, CA)" or "OTE range". */
  label: string;
  /** Text just before the band, used to tell base from OTE. */
  before?: string;
}

const MONEY = String.raw`\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{2,3}(?:\.\d+)?\s?[kK]|\d{4,7}(?:\.\d+)?)`;
const RANGE = new RegExp(`${MONEY}\\s*(?:USD\\s*)?(?:-|–|—|to|and)\\s*${MONEY}`, "g");
// "187,500 USD – 364,000 USD" (NVIDIA and other Workday sites): no dollar sign.
const USD_AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s*USD`;
const RANGE_USD = new RegExp(`${USD_AMOUNT}\\s*(?:-|–|—|to)\\s*${USD_AMOUNT}`, "g");

const toK = (s: string) => {
  const v = parseFloat(s.replace(/[,\s$]/g, "").replace(/k$/i, ""));
  return /k$/i.test(s.trim()) ? v : v / 1000;
};

// Currency codes right after a band. Descriptions lose spaces between HTML blocks,
// so "CADWhat we offer" must still count as CAD.
const CURRENCY_CODE = /\b(cad|aud|sgd|nzd|hkd|mxn|gbp|eur|inr)\b|canadian dollars?|C\$|A\$/i;
const CURRENCY_GLUED = /\b(CAD|AUD|SGD|NZD|HKD|MXN|GBP|EUR|INR)(?=[A-Z][a-z])/;
const otherCurrency = (s: string) => CURRENCY_CODE.test(s) || CURRENCY_GLUED.test(s);
const OTHER_COUNTRY = /\b(canada|canadian|ontario|toronto|vancouver|montreal|united kingdom|london|ireland|dublin|europe|emea|australia|india|singapore)\b/i;
const US_LABEL = /\b(US|USA)\b|U\.S\.|united states/i;
const otherCountry = (near: string) => (OTHER_COUNTRY.test(near) || /\b(CAN|UK)\b/.test(near)) && !US_LABEL.test(near);
const PERIOD = /\/\s*(hr|hour|month|mo)\b|per (hour|month)|hourly|monthly/i;
// Numbers that aren't this job's pay.
const NOT_PAY = /\b(sales will be|typical (sales|deals?)|deal sizes?|deals? (of|between|from|ranging)|contract values?|ARR|revenue|raised|funding|valuation|quota|reimburse\w*|stipend|allowance|relocation|sign[- ]on|referral bonus|budget for|tuition|learning)\b[^$]{0,40}$/i;
// Keywords that say which kind of band follows. The one nearest the number wins.
const VARIABLE_KW = /\b(OTE|on[- ]target|commissions?|variable|incentive|bonus(es)?|total (cash|target)|target earnings)\b/gi;
const BASE_KW = /\b(base|salary|salaries)\b/gi;

function lastIndex(re: RegExp, s: string): number {
  let i = -1;
  for (const m of s.matchAll(re)) i = m.index!;
  return i;
}

function isVariable(before: string): boolean {
  return lastIndex(VARIABLE_KW, before) > lastIndex(BASE_KW, before);
}

/** All yearly USD bands in a description, each with the text that labels it. */
export function findBands(text: string): PayBand[] {
  const raw: { lo: number; hi: number; start: number; end: number; after: string }[] = [];
  const starts: number[] = []; // every range, kept or not, ends the label of the one before it
  for (const m of [...text.matchAll(RANGE), ...text.matchAll(RANGE_USD)]) {
    const start = m.index!;
    const end = start + m[0].length;
    starts.push(start);
    if (raw.some((r) => start < r.end && end > r.start)) continue; // same band matched by both patterns
    const after = text.slice(end, end + 30);
    const before = text.slice(Math.max(0, start - 12), start);
    if (otherCurrency(after) || /C\$|A\$/.test(before)) continue;
    if (PERIOD.test(after)) continue;
    const lo = toK(m[1]);
    const hi = toK(m[2]);
    if (!(lo >= 20 && hi >= lo && hi <= 2000)) continue;
    raw.push({ lo, hi, start, end, after });
  }
  raw.sort((a, b) => a.start - b.start);
  if (!raw.length) return [];

  // Is each band named before it ("Zone 1 (NYC): $X–$Y") or after it ("$X–$Y in Denver")?
  const last = raw[raw.length - 1];
  const labelsAfter = raw.length > 1 && /^\s*(USD\s*)?(\(?\s*)?(for|in)\b/i.test(text.slice(last.end, last.end + 20));

  const out: PayBand[] = [];
  raw.forEach((r, i) => {
    const prevEnd = i ? raw[i - 1].end : 0;
    const before = text.slice(Math.max(prevEnd, r.start - 160), r.start);
    const nextStart = Math.min(text.length, ...starts.filter((s) => s > r.start));
    const label = labelsAfter ? text.slice(r.end, Math.min(nextStart, r.end + 100)) : before;
    if (NOT_PAY.test(before)) return;
    // Bands labeled for another country ("CAN Pay Range", "Ontario Pay Range").
    if (otherCountry(labelsAfter ? label.slice(0, 60) : label.slice(-60))) return;
    out.push({ lo: r.lo, hi: r.hi, label, before });
  });
  return out;
}

// Metro names a band label may use for a job's city.
const METROS: [RegExp, RegExp][] = [
  [/san francisco|bay area|palo alto|menlo park|mountain view|san mateo|sunnyvale|san jose|oakland|redwood city|south san francisco|foster city|cupertino|santa clara/i, /san francisco|bay area|\bSF\b|silicon valley/i],
  [/new york|nyc|brooklyn|manhattan/i, /new york|\bNYC\b/i],
  [/seattle|bellevue|redmond|kirkland/i, /seattle|bellevue/i],
  [/los angeles|santa monica|culver city|irvine/i, /los angeles|\bLA\b|southern california/i],
  [/washington,? d\.?c|\bdc\b/i, /washington,? d\.?c|\bDC\b/],
];

function locationTerms(locations: string[]): RegExp[] {
  const terms: RegExp[] = [];
  for (const loc of locations) {
    for (const [city, label] of METROS) if (city.test(loc)) terms.push(label);
    // Plain city names: the first part of "Austin, TX" or "Remote - Denver, CO".
    for (const part of loc.split(/[|;]/)) {
      const city = part.replace(/^(remote|hybrid|onsite|on-site)\s*[-–:,]\s*/i, "").split(",")[0].trim();
      if (city.length >= 4 && !/^(remote|hybrid|united states|usa|us|anywhere|north america)$/i.test(city)) {
        terms.push(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"));
      }
    }
  }
  return terms;
}

/** One band (lo, hi in thousands) for a job, from the bands its posting lists. */
export function pickBand(bands: PayBand[], locations: string[] = []): [number, number] | null {
  if (!bands.length) return null;
  let keep = bands;
  // Base pay over OTE / commission, when the posting gives both.
  const base = keep.filter((b) => !isVariable(b.before ?? b.label));
  if (base.length) keep = base;
  // The band labeled with this job's location.
  if (keep.length > 1 && locations.length) {
    const terms = locationTerms(locations);
    const mine = keep.filter((b) => terms.some((t) => t.test(b.label)));
    if (mine.length && mine.length < keep.length) keep = mine;
  }
  const lo = Math.min(...keep.map((b) => b.lo));
  const hi = Math.max(...keep.map((b) => b.hi));
  return [Math.round(lo), Math.round(hi)];
}

/** Yearly USD pay band in thousands, read from the description text. */
export function readPay(text: string, locations: string[] = []): [number, number] | null {
  return pickBand(findBands(text), locations);
}
