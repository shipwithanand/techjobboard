// One-off research probe (not part of the app): sizes candidate job sources in Common Crawl
// and checks robots.txt + whether pages answer from GitHub Actions. Honest UA, slow, no evasion.
import { writeFileSync } from "node:fs";

const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const CRAWLS = ["CC-MAIN-2026-47", "CC-MAIN-2026-43"];
const MAX_PAGES = Number(process.env.MAX_PAGES || 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, opts = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: opts.accept || "*/*", ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout || 30000), redirect: "follow" });
    const body = await res.text();
    return { status: res.status, ms: Date.now() - t0, body, finalUrl: res.url, server: res.headers.get("server") || "", cf: !!res.headers.get("cf-ray"), ct: res.headers.get("content-type") || "" };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, body: "", err: String(e?.cause?.code || e?.message || e) };
  }
}

async function cc(crawl, params) {
  const qs = new URLSearchParams(params).toString();
  for (let i = 0; i < 5; i++) {
    const r = await get(`https://index.commoncrawl.org/${crawl}-index?${qs}`, { timeout: 90000 });
    if (r.status === 200 || r.status === 404) return r;
    await sleep(8000 * 2 ** i);
  }
  return { status: -1, body: "" };
}

// name, CC url pattern, optional regex filter, tenant extractor, feed builder (tenant, sampleUrl) -> url
const SOURCES = [
  ["jobvite", "jobs.jobvite.com/*", null, (u) => u.match(/jobs\.jobvite\.com\/([^\/?#]+)/i)?.[1], (t) => `https://jobs.jobvite.com/${t}/jobs`],
  ["teamtailor", "*.teamtailor.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.teamtailor\.com/i)?.[1], (t) => `https://${t}.teamtailor.com/jobs.rss`],
  ["jazzhr", "*.applytojob.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.applytojob\.com/i)?.[1], (t) => `https://${t}.applytojob.com/apply`],
  ["pinpoint", "*.pinpointhq.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.pinpointhq\.com/i)?.[1], (t) => `https://${t}.pinpointhq.com/postings.json`],
  ["breezy", "*.breezy.hr", null, (u) => u.match(/\/\/([a-z0-9-]+)\.breezy\.hr/i)?.[1], (t) => `https://${t}.breezy.hr/json`],
  ["bamboohr", "*.bamboohr.com", "~url:.*/(careers|jobs).*", (u) => u.match(/\/\/([a-z0-9-]+)\.bamboohr\.com/i)?.[1], (t) => `https://${t}.bamboohr.com/careers/list`],
  ["eightfold", "*.eightfold.ai", "~url:.*careers.*", (u) => u.match(/\/\/([a-z0-9-]+)\.eightfold\.ai/i)?.[1], null],
  ["oracle-orc", "*.oraclecloud.com", "~url:.*CandidateExperience.*", (u) => { const m = u.match(/\/\/([^\/]+oraclecloud\.com)\/.*?\/sites\/([^\/?#]+)/i); return m ? `${m[1]}|${m[2]}` : null; },
    (t) => { const [h, s] = t.split("|"); return `https://${h}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList&finder=findReqs;siteNumber=${s},limit=5`; }],
  ["taleo", "*.taleo.net", "~url:.*careersection.*", (u) => u.match(/\/\/([a-z0-9-]+)\.taleo\.net/i)?.[1], null],
  ["successfactors", "*.successfactors.com", "~url:.*career.*company=.*", (u) => u.match(/company=([^&#]+)/i)?.[1]?.toLowerCase(), null],
  ["ukg-ultipro", "recruiting.ultipro.com/*", null, (u) => u.match(/ultipro\.com\/([^\/?#]+)/i)?.[1]?.toUpperCase(), null],
  ["ukg-ultipro2", "recruiting2.ultipro.com/*", null, (u) => u.match(/ultipro\.com\/([^\/?#]+)/i)?.[1]?.toUpperCase(), null],
  ["paylocity", "recruiting.paylocity.com/*", null, (u) => u.match(/jobs\/(?:all|details)\/([0-9a-f-]{6,})/i)?.[1], null],
  ["dover", "app.dover.com/*", "~url:.*/jobs/.*", (u) => u.match(/\/jobs\/([^\/?#]+)/i)?.[1], null],
  ["adp-wfn", "workforcenow.adp.com/*", "~url:.*cid=.*", (u) => u.match(/cid=([0-9a-f-]+)/i)?.[1], null],
  ["avature", "*.avature.net", null, (u) => u.match(/\/\/([a-z0-9-]+)\.avature\.net/i)?.[1], null],
  ["personio", "*.jobs.personio.de", null, (u) => u.match(/\/\/([a-z0-9-]+)\.jobs\.personio\.de/i)?.[1], (t) => `https://${t}.jobs.personio.de/xml`],
  ["personio-com", "*.jobs.personio.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.jobs\.personio\.com/i)?.[1], (t) => `https://${t}.jobs.personio.com/xml`],
  ["zoho", "*.zohorecruit.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.zohorecruit\.com/i)?.[1], null],
  ["comeet", "www.comeet.com/jobs/*", null, (u) => u.match(/comeet\.com\/jobs\/([^\/?#]+)/i)?.[1], null],
  ["dayforce", "jobs.dayforcehcm.com/*", null, (u) => u.match(/dayforcehcm\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([^\/?#]+)/)?.[1]?.toLowerCase(), null],
  ["paycom", "*.paycomonline.net", "~url:.*[Cc]areer.*", (u) => u.match(/clientkey=([^&#]+)/i)?.[1], null],
  ["polymer", "jobs.polymer.co/*", null, (u) => u.match(/polymer\.co\/([^\/?#]+)/i)?.[1], null],
  ["trakstar", "*.hire.trakstar.com", null, (u) => u.match(/\/\/([a-z0-9-]+)\.hire\.trakstar\.com/i)?.[1], null],
  ["freshteam", "*.freshteam.com", "~url:.*/jobs.*", (u) => u.match(/\/\/([a-z0-9-]+)\.freshteam\.com/i)?.[1], null],
  ["homerun", "*.homerun.co", null, (u) => u.match(/\/\/([a-z0-9-]+)\.homerun\.co/i)?.[1], null],
  ["manatal", "www.careers-page.com/*", null, (u) => u.match(/careers-page\.com\/([^\/?#]+)/i)?.[1], null],
  ["workable-ref", "apply.workable.com/*", null, (u) => u.match(/apply\.workable\.com\/([^\/?#]+)/i)?.[1], null],
];
const SKIP_TENANTS = new Set(["www", "app", "api", "careers", "career", "jobs", "help", "support", "static", "cdn", "assets", "blog", "status", "docs", "login", "auth", "j", "robots.txt"]);

const robotsCache = new Map();
async function robots(host) {
  if (robotsCache.has(host)) return robotsCache.get(host);
  const r = await get(`https://${host}/robots.txt`, { timeout: 15000 });
  const out = { status: r.status, ms: r.ms, cf: r.cf, server: r.server, text: (r.body || "").slice(0, 1500) };
  robotsCache.set(host, out);
  await sleep(800);
  return out;
}

const only = (process.env.ONLY || "").split(",").filter(Boolean);
const results = {};
for (const [name, pattern, filter, tenantOf, feedOf] of SOURCES) {
  if (only.length && !only.includes(name)) continue;
  const res = { pattern, filter, crawl: null, numPages: null, pagesRead: 0, captures: 0, tenants: 0, sampleTenants: [], probes: [], robots: {} };
  for (const crawl of CRAWLS) {
    const base = { url: pattern, output: "json", fl: "url,status" };
    if (filter) base.filter = filter;
    const np = await cc(crawl, { ...base, showNumPages: "true" });
    if (np.status !== 200) continue;
    try { res.numPages = JSON.parse(np.body).pages; } catch { continue; }
    res.crawl = crawl;
    const tenants = new Map();
    for (let p = 0; p < Math.min(res.numPages, MAX_PAGES); p++) {
      const r = await cc(crawl, { ...base, page: String(p) });
      if (r.status !== 200) continue;
      res.pagesRead++;
      for (const line of r.body.split("\n")) {
        if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        res.captures++;
        const t = tenantOf(j.url);
        if (!t || SKIP_TENANTS.has(t.toLowerCase())) continue;
        if (!tenants.has(t)) tenants.set(t, j.url);
      }
      await sleep(1500);
    }
    res.tenants = tenants.size;
    const all = [...tenants.entries()];
    // spread the sample across the alphabet
    const pick = [];
    for (let i = 0; i < Math.min(5, all.length); i++) pick.push(all[Math.floor((i * all.length) / Math.min(5, all.length))]);
    res.sampleTenants = all.slice(0, 40).map(([t]) => t);
    for (const [t, sample] of pick) {
      const host = new URL(sample).host;
      if (!res.robots[host] && Object.keys(res.robots).length < 2) res.robots[host] = await robots(host);
      const page = await get(sample, { accept: "text/html,*/*" });
      const pr = { tenant: t, sample, status: page.status, ms: page.ms, cf: page.cf, server: page.server, err: page.err, jsonld: /"@type"\s*:\s*"JobPosting"/.test(page.body || ""), bytes: (page.body || "").length };
      if (feedOf) {
        await sleep(800);
        const f = await get(feedOf(t, sample), { accept: "application/json, application/xml, text/xml, */*" });
        const b = f.body || "";
        let count = null;
        try { const j = JSON.parse(b); count = Array.isArray(j) ? j.length : Array.isArray(j?.data) ? j.data.length : Array.isArray(j?.result) ? j.result.length : j?.items?.[0]?.TotalJobsCount ?? j?.count ?? null; } catch {}
        if (count == null) count = (b.match(/<item>|<position>|\/job\//g) || []).length;
        pr.feed = { url: feedOf(t, sample), status: f.status, ms: f.ms, ct: f.ct, count, err: f.err };
      }
      res.probes.push(pr);
      await sleep(1000);
    }
    break;
  }
  results[name] = res;
  console.log(`${name}: crawl=${res.crawl} pages=${res.numPages} read=${res.pagesRead} captures=${res.captures} tenants=${res.tenants}`);
  for (const p of res.probes) console.log(`   ${p.status} ${p.ms}ms cf=${p.cf} ld=${p.jsonld} ${p.sample}${p.feed ? ` | feed ${p.feed.status} n=${p.feed.count}` : ""}${p.err ? " err=" + p.err : ""}`);
  for (const [h, r] of Object.entries(res.robots)) console.log(`   robots ${h}: ${r.status} ${r.text.replace(/\s+/g, " ").slice(0, 400)}`);
}

// Big employers' own career sites and official feeds (status + robots only).
const DIRECT = [
  ["amazon", "https://www.amazon.jobs/en/search.json?base_query=software%20engineer&loc_query=United%20States&result_limit=1", "www.amazon.jobs"],
  ["google", "https://www.google.com/about/careers/applications/jobs/results/?q=software%20engineer&location=United%20States", "www.google.com"],
  ["apple", "https://jobs.apple.com/en-us/search?search=software&location=united-states-USA", "jobs.apple.com"],
  ["microsoft", "https://apply.careers.microsoft.com/careers?query=software%20engineer&location=United%20States", "apply.careers.microsoft.com"],
  ["meta", "https://www.metacareers.com/jobs?q=software%20engineer", "www.metacareers.com"],
  ["usajobs-api", "https://data.usajobs.gov/api/search?Keyword=software", "data.usajobs.gov"],
];
results.direct = {};
for (const [name, url, host] of DIRECT) {
  const rb = await robots(host);
  const r = await get(url, { accept: "application/json,text/html,*/*" });
  let hits = null; try { hits = JSON.parse(r.body).hits ?? null; } catch {}
  results.direct[name] = { url, status: r.status, ms: r.ms, cf: r.cf, server: r.server, hits, jsonld: /"@type"\s*:\s*"JobPosting"/.test(r.body || ""), robots: rb };
  console.log(`${name}: ${r.status} ${r.ms}ms hits=${hits} | robots ${rb.status}: ${rb.text.replace(/\s+/g, " ").slice(0, 600)}`);
  await sleep(1000);
}
writeFileSync("probe-results.json", JSON.stringify(results, null, 1));
