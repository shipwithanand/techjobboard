// Nightly: fill in the website of companies the collector couldn't find one for, so their logo
// shows instead of a letter. Only ever fills an EMPTY companies.domain; never changes one.
// Each company is tried at most every 30 days (companies.domain_checked_at).
import { careersLinks, guessDomains, linksToBoard, siteFromCareersPage, titleNamesCompany, baseDomain } from "../company-sites";
import { readyDb } from "./db";

const UA = "Mozilla/5.0 (compatible; techjobboard/1.0; +https://techjobboard.dev)";

async function page(url: string, ms = 10_000): Promise<{ html: string; url: string } | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("html")) return null;
    return { html: (await r.text()).slice(0, 800_000), url: r.url };
  } catch {
    return null;
  }
}

/** The company's site, or null. `how` says which rule found it. */
export async function findSite(c: { name: string; ats: string; board: string; jobUrl: string | null }): Promise<{ domain: string; how: "careers-page" | "name-guess" } | null> {
  if (c.jobUrl) {
    const p = await page(c.jobUrl);
    const d = p && siteFromCareersPage(p.html, c.name);
    if (d) return { domain: d, how: "careers-page" };
  }
  for (const guess of guessDomains(c.name)) {
    const home = await page(`https://${guess}`, 8_000);
    if (!home || !titleNamesCompany(home.html, c.name)) continue;
    let linked = linksToBoard(home.html, c.ats, c.board);
    for (const next of linked ? [] : careersLinks(home.html, home.url)) {
      const p = await page(next, 8_000);
      if (p && linksToBoard(p.html, c.ats, c.board)) {
        linked = true;
        break;
      }
    }
    if (linked) return { domain: baseDomain(new URL(home.url).hostname), how: "name-guess" };
  }
  return null;
}

export interface SitesSummary { tried: number; careersPage: number; nameGuess: number; notFound: number }

export async function fillCompanySites(opts: { max?: number; budgetMs?: number } = {}): Promise<SitesSummary> {
  const { max = 300, budgetMs = 15 * 60_000 } = opts;
  const end = Date.now() + budgetMs;
  const sql = await readyDb();
  const due = await sql<{ id: number; name: string; ats: string; board: string; job_url: string | null }[]>`
    select c.id, c.name, c.ats, c.board,
      (select coalesce(j.posting_url, j.apply_url) from jobs j where j.company_id = c.id and j.closed_at is null order by j.posted_at desc limit 1) as job_url
    from companies c
    where c.active and c.open_jobs > 0 and c.domain is null
      and (c.domain_checked_at is null or c.domain_checked_at < now() - interval '30 days')
    order by c.open_jobs desc limit ${max}`;
  const out: SitesSummary = { tried: 0, careersPage: 0, nameGuess: 0, notFound: 0 };
  for (let i = 0; i < due.length && Date.now() < end; i += 4) {
    await Promise.all(
      due.slice(i, i + 4).map(async (c) => {
        out.tried++;
        const hit = await findSite({ name: c.name, ats: c.ats, board: c.board, jobUrl: c.job_url }).catch(() => null);
        if (hit) {
          if (hit.how === "careers-page") out.careersPage++;
          else out.nameGuess++;
          console.log(`${c.name}: ${hit.domain} (${hit.how})`);
        } else out.notFound++;
        // Only an empty domain is ever filled.
        await sql`update companies set domain = coalesce(domain, ${hit?.domain ?? null}), domain_checked_at = now() where id = ${c.id}`;
        // A profile read without a website missed the home page: read it again tonight.
        if (hit) await sql`update company_profiles set read_at = null where company_id = ${c.id}`.catch(() => {});
      }),
    );
  }
  return out;
}
