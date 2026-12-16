// What the company page's "About" tab shows, and the pure helpers that build it. Filled once per
// company by the nightly "Read company profiles" workflow (lib/server/company-profiles.ts) and stored
// in company_profiles, so a page visit is one small row read: no outside calls.
import { US_STATES } from "./us-states";

export interface NewsItem {
  title: string;
  /** The news site's name or domain. */
  source: string;
  url: string;
  /** ISO date the article was first seen. */
  date: string;
  topic: NewsTopic;
}

export const NEWS_TOPICS = ["Growth", "AI", "Product", "Deal", "Funding", "Earnings", "Hiring", "Layoffs", "Leadership", "Policy", "Legal", "Other"] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];

export const THEME_KINDS = ["Growing", "Betting on", "New deal", "Launched", "Raised", "Cutting", "Leadership", "Watch"] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];
export interface NewsTheme {
  kind: ThemeKind;
  line: string;
}

/** Sticker look per theme: emoji and colour. */
export const THEME_LOOK: Record<ThemeKind, { icon: string; tone: "sun" | "lil" | "mint" | "pink" | "sky" }> = {
  Growing: { icon: "🚀", tone: "sun" },
  "Betting on": { icon: "🎯", tone: "lil" },
  "New deal": { icon: "🤝", tone: "mint" },
  Launched: { icon: "✨", tone: "sky" },
  Raised: { icon: "💰", tone: "mint" },
  Cutting: { icon: "✂️", tone: "pink" },
  Leadership: { icon: "👤", tone: "sky" },
  Watch: { icon: "👀", tone: "pink" },
};

export const CATEGORIES = [
  "AI", "Cloud & infrastructure", "Developer tools", "Data & analytics", "Security", "Fintech", "E-commerce & retail",
  "Enterprise software", "Health", "Consumer apps", "Media & entertainment", "Gaming", "Hardware & devices",
  "Transportation & logistics", "Education", "Government & defense", "Energy & climate", "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface CompanyProfile {
  /** One line under the name: what they make, in plain words. */
  tagline: string;
  /** 2-3 sentences: what the company does and where tech people work there. */
  about: string;
  knownFor: string[];
  customers: string | null;
  category: Category | null;
  founded: number | null;
  /** "Seattle, WA" */
  hq: string | null;
  /** Rounded band, e.g. "201-500", "10,000+". */
  size: string | null;
  ownership: "Public" | "Private" | "Nonprofit" | null;
  ticker: string | null;
  wikidata: string | null;
  perks: string[];
  /** Where the facts came from, e.g. ["amazon.com", "Amazon's job posts", "Wikidata"]. */
  sources: string[];
  readAt: Date;
  news: NewsItem[];
  themes: NewsTheme[];
  newsCheckedAt: Date | null;
}

/** How long before a company is read again, and how far back news counts. */
export const PROFILE_DAYS = 90;
export const NEWS_MAX_AGE_DAYS = 60;
export const MAX_NEWS = 6;
export const MAX_THEMES = 4;

const BANDS: [number, string][] = [[10, "1-10"], [50, "11-50"], [200, "51-200"], [500, "201-500"], [1000, "501-1,000"], [5000, "1,001-5,000"], [10000, "5,001-10,000"]];
/** Employee count -> the rounded band we show. */
export function sizeBand(n: number | null | undefined): string | null {
  if (!n || !Number.isFinite(n) || n < 1) return null;
  for (const [max, band] of BANDS) if (n <= max) return band;
  return "10,000+";
}

const STATE_CODE = new Map(Object.entries(US_STATES).map(([code, name]) => [name.toLowerCase(), code]));
/** "Seattle" + "Washington" -> "Seattle, WA"; a non-US state is kept as is. */
export function hqText(city: string | null | undefined, region: string | null | undefined, country?: string | null): string | null {
  const c = city?.trim();
  if (!c) return null;
  const r = region?.trim();
  if (r) return `${c}, ${STATE_CODE.get(r.toLowerCase()) ?? r}`;
  return country && !/united states/i.test(country) ? `${c}, ${country}` : c;
}

/** Website variants Wikidata may list for a domain (P856 "official website"). */
export function siteVariants(domain: string): string[] {
  const d = domain.replace(/^www\./, "").toLowerCase();
  const out: string[] = [];
  for (const proto of ["https://", "http://"]) for (const host of [d, `www.${d}`]) for (const end of ["", "/"]) out.push(`${proto}${host}${end}`);
  return out;
}

export interface WikidataFacts {
  wikidata: string | null;
  founded: number | null;
  hq: string | null;
  size: string | null;
  ownership: "Public" | null;
  ticker: string | null;
}

type Binding = Record<string, { value: string } | undefined>;
/** SPARQL rows -> facts. Several rows per company (one per HQ / count / listing): take the first item. */
export function wikidataFacts(rows: Binding[]): WikidataFacts | null {
  if (!rows.length || !rows[0].item) return null;
  const item = rows[0].item.value;
  const mine = rows.filter((r) => r.item?.value === item);
  const years = mine.map((r) => Number(r.inception?.value.slice(0, 4))).filter((y) => y > 1700 && y <= new Date().getUTCFullYear());
  const employees = Math.max(0, ...mine.map((r) => Number(r.employees?.value)).filter(Number.isFinite));
  const hqRow = mine.find((r) => r.hqLabel?.value && !/^Q\d+$/.test(r.hqLabel.value));
  const tickerRow = mine.find((r) => r.ticker?.value);
  const listed = mine.some((r) => r.exchange?.value);
  return {
    wikidata: item.replace(/^https?:\/\/www\.wikidata\.org\/entity\//, ""),
    founded: years.length ? Math.min(...years) : null,
    hq: hqRow ? hqText(hqRow.hqLabel!.value, hqRow.stateLabel?.value, hqRow.countryLabel?.value) : null,
    size: sizeBand(employees),
    ownership: listed ? "Public" : null,
    ticker: tickerRow ? tickerRow.ticker!.value.toUpperCase() : null,
  };
}

export const wikidataQuery = (domain: string) => `SELECT ?item ?inception ?hqLabel ?stateLabel ?countryLabel ?employees ?exchange ?ticker WHERE {
  VALUES ?site { ${siteVariants(domain).map((u) => `<${u}>`).join(" ")} }
  ?item wdt:P856 ?site .
  OPTIONAL { ?item wdt:P571 ?inception }
  OPTIONAL { ?item wdt:P159 ?hq . OPTIONAL { ?hq wdt:P131 ?state . ?state wdt:P31 wd:Q35657 } OPTIONAL { ?hq wdt:P17 ?country } }
  OPTIONAL { ?item wdt:P1128 ?employees }
  OPTIONAL { ?item p:P414 ?listing . ?listing ps:P414 ?exchange . OPTIONAL { ?listing pq:P249 ?ticker } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} LIMIT 40`;

/** A news-index article: GDELT DOC API "artlist" JSON. */
export interface RawArticle {
  url: string;
  title: string;
  domain: string;
  seendate: string; // 20261215T120000Z
  language?: string;
}

const gdeltDate = (s: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
};

/** Cleans and de-duplicates news-index results: English, recent, one copy of each story. */
export function cleanArticles(raw: RawArticle[], now = Date.now()): (RawArticle & { at: Date })[] {
  const seen = new Set<string>();
  const out: (RawArticle & { at: Date })[] = [];
  for (const a of raw) {
    const at = gdeltDate(a.seendate);
    if (!at || now - at.getTime() > NEWS_MAX_AGE_DAYS * 86_400_000) continue;
    if (a.language && !/^english$/i.test(a.language)) continue;
    const title = a.title?.replace(/\s+/g, " ").trim();
    if (!title || title.length < 20 || !/^https?:\/\//.test(a.url)) continue;
    const key = title.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").slice(0, 8).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...a, title, at });
  }
  return out.sort((x, y) => y.at.getTime() - x.at.getTime());
}

/** The words we search the news for: the company name, quoted, minus "Inc." and the like. */
export function newsQuery(name: string): string {
  return `"${bareName(name)}" sourcelang:english`;
}

const bareName = (name: string) => name.replace(/[,.]?\s+(inc|llc|ltd|corp|corporation|co|plc|gmbh|technologies)\.?$/i, "").replace(/["()]/g, "").trim();

/** Hacker News search words: the company name, quoted, minus "Inc." and the like. */
export const hnQuery = (name: string) => `"${bareName(name)}"`;

/** Hacker News stories -> articles: only linked stories whose title names the company as a word. */
export function hnArticles(hits: { title?: string; url?: string | null; created_at_i?: number }[], name: string): RawArticle[] {
  const bare = bareName(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = new RegExp(`(^|[^A-Za-z0-9])${bare}($|[^A-Za-z0-9])`, "i");
  const out: RawArticle[] = [];
  for (const h of hits) {
    if (!h.title || !h.url || !h.created_at_i || !word.test(h.title)) continue;
    let host: string;
    try {
      host = new URL(h.url).hostname;
    } catch {
      continue;
    }
    const seendate = new Date(h.created_at_i * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    out.push({ url: h.url, title: h.title, domain: host, seendate, language: "English" });
  }
  return out;
}

/** A key for a set of articles: when it hasn't changed since the last check, the AI isn't asked again. */
export const newsKey = (urls: string[]) => [...urls].sort().join("|");

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const strs = (v: unknown, n: number, max: number) =>
  Array.isArray(v) ? [...new Set(v.map((x) => str(x, max)).filter(Boolean))].slice(0, n) : [];

export interface ProfileReading {
  tagline: string;
  about: string;
  knownFor: string[];
  customers: string | null;
  category: Category | null;
  founded: number | null;
  hq: string | null;
  employees: number | null;
  perks: string[];
}

/** The AI's company read, checked and trimmed. Empty about = not enough to say. */
export function tidyProfileReading(r: Record<string, unknown>): ProfileReading {
  const year = Number(r.founded);
  const emp = Number(r.employees);
  const cat = str(r.category, 40) as Category;
  return {
    tagline: str(r.tagline, 110),
    about: str(r.about, 600),
    knownFor: strs(r.known_for, 6, 40),
    customers: str(r.customers, 60) || null,
    category: (CATEGORIES as readonly string[]).includes(cat) ? cat : null,
    founded: Number.isInteger(year) && year > 1800 && year <= new Date().getUTCFullYear() ? year : null,
    hq: str(r.headquarters, 60) || null,
    employees: Number.isFinite(emp) && emp > 0 ? Math.round(emp) : null,
    perks: strs(r.perks, 8, 40),
  };
}

/** The AI's news read: which numbered articles are about the company, their topics, and themes. */
export function tidyNewsReading(r: Record<string, unknown>, articles: (RawArticle & { at: Date })[]): { news: NewsItem[]; themes: NewsTheme[] } {
  const items = Array.isArray(r.items) ? (r.items as Record<string, unknown>[]) : [];
  const news: NewsItem[] = [];
  for (const it of items) {
    const a = articles[Number(it.n) - 1];
    if (!a || it.about_company !== true || news.some((x) => x.url === a.url)) continue;
    const topic = (NEWS_TOPICS as readonly string[]).includes(String(it.topic)) ? (it.topic as NewsTopic) : "Other";
    news.push({ title: a.title, source: a.domain.replace(/^www\./, ""), url: a.url, date: a.at.toISOString(), topic });
  }
  news.sort((x, y) => y.date.localeCompare(x.date));
  const themes: NewsTheme[] = [];
  for (const t of Array.isArray(r.themes) ? (r.themes as Record<string, unknown>[]) : []) {
    const kind = String(t.kind) as ThemeKind;
    const line = str(t.line, 90);
    if (!(THEME_KINDS as readonly string[]).includes(kind) || !line || themes.length >= MAX_THEMES) continue;
    themes.push({ kind, line });
  }
  const kept = news.slice(0, MAX_NEWS);
  // No headlines left: no themes either (themes must come from shown headlines).
  return { news: kept, themes: kept.length ? themes : [] };
}

/** News still worth showing: within NEWS_MAX_AGE_DAYS. Themes go with them. */
export function freshNews(p: Pick<CompanyProfile, "news" | "themes">, now = Date.now()): { news: NewsItem[]; themes: NewsTheme[] } {
  const news = p.news.filter((n) => now - Date.parse(n.date) <= NEWS_MAX_AGE_DAYS * 86_400_000);
  return { news, themes: news.length ? p.themes : [] };
}

/** "Dec 12" */
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
