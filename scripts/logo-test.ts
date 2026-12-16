// ONE-OFF, READ-ONLY test: for companies with no website on file, can their public careers page
// give us the website (best) or a logo? Writes nothing to the database. Prints a summary + table.
import postgres from "postgres";

const ATS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|workday\.com|workable\.com|smartrecruiters\.com|gem\.com|rippling\.com|recruitee\.com|eightfold\.ai|amazon\.jobs|oraclecloud\.com|jobvite\.com|bamboohr\.com|icims\.com|linkedin\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|google\.com|googleapis\.com|gstatic\.com|cloudfront\.net|amazonaws\.com|glassdoor\.com|indeed\.com|eeoc\.gov|dol\.gov|w3\.org|schema\.org|cloudflare\.com|jsdelivr\.net|unpkg\.com|apple\.com|microsoft\.com|hcaptcha\.com|recaptcha\.net|onetrust\.com|cookielaw\.org)$/i;
const STOP = new Set(["inc", "llc", "ltd", "corp", "corporation", "company", "co", "the", "group", "holdings", "technologies", "technology", "labs", "ai", "us", "usa", "and"]);
const UA = "Mozilla/5.0 (compatible; techjobboard-logo-test/1.0)";

function base(host: string) {
  const p = host.toLowerCase().replace(/^www\./, "").split(".");
  const n = p.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2;
  return p.slice(-n).join(".");
}
function keys(name: string) {
  const w = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x && !STOP.has(x));
  return { joined: w.join(""), first: w[0] ?? "", words: w };
}
const like = (label: string, k: ReturnType<typeof keys>) =>
  !!k.joined && (label === k.joined || label.includes(k.joined) || (k.first.length >= 4 && label.startsWith(k.first)) || (label.length >= 4 && k.joined.startsWith(label)));

async function get(url: string, ms = 12000): Promise<{ ok: boolean; status: number; html: string; url: string }> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
    const html = r.ok ? (await r.text()).slice(0, 600_000) : "";
    return { ok: r.ok, status: r.status, html, url: r.url };
  } catch {
    return { ok: false, status: 0, html: "", url };
  }
}

/** Website from the careers page: any link/src to a non-hiring-tool host that looks like the name. */
function siteFromPage(html: string, k: ReturnType<typeof keys>): string | null {
  const count = new Map<string, number>();
  for (const m of html.matchAll(/(?:href|src|content|action)\s*=\s*["'](https?:\/\/[^"'\s>]+)/gi)) {
    let host: string;
    try { host = new URL(m[1]).hostname; } catch { continue; }
    if (ATS.test(host)) continue;
    const d = base(host);
    if (!like(d.split(".")[0], k)) continue;
    count.set(d, (count.get(d) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Header logo: og:image, or an <img> whose class/id/alt/src says logo. */
function logoFromPage(html: string, pageUrl: string): string | null {
  const abs = (u: string) => { try { return new URL(u, pageUrl).href; } catch { return null; } };
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/logo/i.test(tag)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)/i.exec(tag)?.[1];
    if (src && !/data:|sprite|powered|icims|greenhouse|lever|workday|ashby/i.test(src)) return abs(src);
  }
  const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] ?? /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image/i.exec(html)?.[1];
  return og && !/greenhouse|lever|workday|ashby|icims|smartrecruiters|workable/i.test(og) ? abs(og) : null;
}

/** Guess name.com / name.ai / name.io etc.; keep one only if its <title> mentions a name word. */
async function guessSite(name: string, k: ReturnType<typeof keys>): Promise<string | null> {
  const labels = [...new Set([k.joined, k.words.join("-"), k.first].filter((x) => x.length >= 3))];
  for (const l of labels) {
    for (const tld of ["com", "ai", "io", "co", "tech"]) {
      const r = await get(`https://${l}.${tld}`, 8000);
      if (!r.ok) continue;
      const title = (/<title[^>]*>([^<]*)/i.exec(r.html)?.[1] ?? "").toLowerCase();
      const og = (/og:site_name["'][^>]+content=["']([^"']+)/i.exec(r.html)?.[1] ?? "").toLowerCase();
      const hay = `${title} ${og}`;
      if (k.words.length && k.words.every((w) => hay.includes(w))) return base(new URL(r.url).hostname);
    }
  }
  return null;
}

async function main() {
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2 });
  const n = Number(process.env.LIMIT ?? 50);
  const rows = await sql<{ name: string; ats: string; open_jobs: number; url: string | null }[]>`
    select c.name, c.ats, c.open_jobs,
      (select coalesce(j.posting_url, j.apply_url) from jobs j where j.company_id = c.id and j.closed_at is null order by j.posted_at desc limit 1) as url
    from companies c
    where c.active and c.open_jobs > 0 and c.domain is null
    order by c.open_jobs desc, c.name
    limit ${n}`;
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from companies where active and open_jobs > 0 and domain is null`;
  const [{ all }] = await sql<{ all: number }[]>`select count(*)::int as "all" from companies where active and open_jobs > 0`;
  await sql.end();

  const out: { name: string; ats: string; page: number; site: string; how: string; logo: string }[] = [];
  for (const r of rows) {
    const k = keys(r.name);
    let site: string | null = null, how = "", logo: string | null = null, status = 0;
    if (r.url) {
      const p = await get(r.url);
      status = p.status;
      if (p.ok) {
        site = siteFromPage(p.html, k);
        if (site) how = "careers page link";
        logo = logoFromPage(p.html, p.url);
      }
    }
    if (!site) { site = await guessSite(r.name, k); if (site) how = "name guess (title matched)"; }
    out.push({ name: r.name, ats: r.ats, page: status, site: site ?? "", how: how || (logo ? "logo image only" : "nothing"), logo: logo ?? "" });
    console.log(`${r.name} | ${r.ats} | page ${status} | ${site ?? "-"} | ${how || "-"} | ${logo ? logo.slice(0, 90) : "-"}`);
  }
  const c = (h: string) => out.filter((o) => o.how === h).length;
  console.log("\n=== SUMMARY ===");
  console.log(`Companies with jobs: ${all}; with no website on file: ${total}; tested: ${out.length}`);
  console.log(`Website from careers page link: ${c("careers page link")}`);
  console.log(`Website from name guess: ${c("name guess (title matched)")}`);
  console.log(`Logo image only (no website): ${c("logo image only")}`);
  console.log(`Nothing found: ${c("nothing")}`);
  console.log(`Careers page did not load: ${out.filter((o) => o.page !== 200).length}`);
  console.log("\nBy hiring system:");
  const by = new Map<string, [number, number]>();
  for (const o of out) { const v = by.get(o.ats) ?? [0, 0]; v[0]++; if (o.site) v[1]++; by.set(o.ats, v); }
  for (const [a, [t, s]] of by) console.log(`  ${a}: ${s}/${t} websites found`);
}
main().catch((e) => { console.error(e); process.exit(1); });
