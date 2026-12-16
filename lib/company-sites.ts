// Finding a company's own website (for its logo) when the collector couldn't. Pure helpers here;
// the nightly run that fetches pages is lib/server/company-sites.ts.
//
// Two ways, safest first:
//  1. Its public careers page links to its own site (a host that looks like its name).
//  2. A guess from the name (name.com, name.ai, ...), kept ONLY if that site's title names the
//     company AND the site (or its careers page) links back to the same hiring board. The
//     Dec 16 test showed title-only guesses pick wrong companies (City of New York -> cityofnewyork.co).

/** Hosts that are never a company's own site: hiring tools, social, CDNs, trackers. */
export const NOT_COMPANY_HOST =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|workday\.com|workable\.com|smartrecruiters\.com|gem\.com|rippling\.com|ripplingcdn\.com|recruitee\.com|eightfold\.ai|amazon\.jobs|oraclecloud\.com|jobvite\.com|bamboohr\.com|icims\.com|linkedin\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|tiktok\.com|google\.com|googleapis\.com|gstatic\.com|googletagmanager\.com|cloudfront\.net|amazonaws\.com|azureedge\.net|akamaized\.net|glassdoor\.com|indeed\.com|eeoc\.gov|dol\.gov|w3\.org|schema\.org|cloudflare\.com|jsdelivr\.net|unpkg\.com|hcaptcha\.com|recaptcha\.net|onetrust\.com|cookielaw\.org|zscdn\.net)$/i;
const ASSET_HOST = /(^|[.-])(cdn|static|assets?|img|images|media|fonts?|files|uploads)([.-]|$)/i;

const STOP = new Set(["inc", "llc", "ltd", "corp", "corporation", "company", "co", "the", "group", "holdings", "technologies", "technology", "labs", "ai", "us", "usa", "and", "of"]);

export interface NameKeys { joined: string; first: string; words: string[] }

export function nameKeys(name: string): NameKeys {
  const words = name.toLowerCase().normalize("NFKD").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
  return { joined: words.join(""), first: words[0] ?? "", words };
}

/** Registrable part of a host: careers.us.acme.co.uk -> acme.co.uk. */
export function baseDomain(host: string): string {
  const p = host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "").split(".");
  const n = p.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2;
  return p.slice(-n).join(".");
}

/** Does this domain's first label look like the company's name? */
export function looksLikeName(domain: string, k: NameKeys): boolean {
  const label = domain.split(".")[0];
  if (!k.joined || label.length < 2) return false;
  return label === k.joined || label.includes(k.joined) || (k.first.length >= 4 && label.startsWith(k.first)) || (label.length >= 4 && k.joined.startsWith(label));
}

/** The company's site from links on its careers page: the most-linked name-like host. */
export function siteFromCareersPage(html: string, name: string): string | null {
  const k = nameKeys(name);
  const count = new Map<string, number>();
  for (const m of html.matchAll(/(?:href|src|content|action)\s*=\s*["'](https?:\/\/[^"'\s>]+)/gi)) {
    let host: string;
    try {
      host = new URL(m[1]).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (NOT_COMPANY_HOST.test(host) || ASSET_HOST.test(host)) continue;
    const d = baseDomain(host);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) || ASSET_HOST.test(d.split(".")[0]) || !looksLikeName(d, k)) continue;
    count.set(d, (count.get(d) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Addresses to try for a name: acme.com, acme.ai, acme.io, ... (joined, hyphenated and first word). */
export function guessDomains(name: string): string[] {
  const k = nameKeys(name);
  const labels = [...new Set([k.joined, k.words.join("-"), k.words.length > 1 ? k.first : ""].filter((l) => l.length >= 3 && l.length <= 40))];
  return labels.flatMap((l) => ["com", "ai", "io", "co", "tech", "us"].map((t) => `${l}.${t}`));
}

/** Every name word appears in the page's title or site name. */
export function titleNamesCompany(html: string, name: string): boolean {
  const k = nameKeys(name);
  if (!k.words.length) return false;
  const title = /<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? "";
  const site = /og:site_name["'][^>]*content=["']([^"']+)/i.exec(html)?.[1] ?? "";
  const hay = `${title} ${site}`.toLowerCase().normalize("NFKD");
  return k.words.every((w) => hay.includes(w));
}

/** The word that marks each hiring system in a link (greenhouse.io/acme, acme.icims.com, ...). */
const ATS_MARK: Record<string, string> = {
  greenhouse: "greenhouse", lever: "lever.co", ashby: "ashbyhq", workable: "workable", smartrecruiters: "smartrecruiters",
  workday: "myworkday", gem: "gem.com", rippling: "rippling", recruitee: "recruitee", icims: "icims", eightfold: "eightfold",
  oracle: "oraclecloud", bamboohr: "bamboohr", jobvite: "jobvite", amazon: "amazon.jobs",
};

/** The board's own id as it appears in links: "eu:acme" -> "acme", "acme.wd5|Ext" -> "acme". */
export function boardToken(board: string): string {
  return board.toLowerCase().replace(/^eu:/, "").split(/[|/]/)[0].split(".")[0].replace(/^careers-/, "");
}

/** The page links to this company's hiring board (same system AND same board id). */
export function linksToBoard(html: string, ats: string, board: string): boolean {
  const mark = ATS_MARK[ats];
  const token = boardToken(board);
  if (!mark || token.length < 3) return false;
  const h = html.toLowerCase();
  let i = h.indexOf(mark);
  while (i !== -1) {
    // The board id within ~120 characters of the system's name, e.g. boards.greenhouse.io/acme
    // or "careers-acme.icims.com".
    if (h.slice(Math.max(0, i - 120), i + 120).includes(token)) return true;
    i = h.indexOf(mark, i + mark.length);
  }
  return false;
}

/** Same-site links that look like a careers page, to check one step deeper. */
export function careersLinks(html: string, pageUrl: string, max = 2): string[] {
  const out: string[] = [];
  let host: string;
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    return out;
  }
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#\s>]+)/gi)) {
    let u: URL;
    try {
      u = new URL(m[1], pageUrl);
    } catch {
      continue;
    }
    if (u.hostname !== host && baseDomain(u.hostname) !== baseDomain(host)) continue;
    if (!/career|jobs|join|work-with-us|open-roles|hiring/i.test(u.pathname + u.hostname)) continue;
    if (!out.includes(u.href)) out.push(u.href);
    if (out.length >= max) break;
  }
  return out;
}
