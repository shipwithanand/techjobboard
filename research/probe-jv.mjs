const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "follow" }); return [r.status, r.url, await r.text()]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = (await get("https://jobs.jobvite.com/payscale/jobs"))[2];
const f = t0.indexOf("jv-search-form"); console.log("FORM", t0.slice(f - 300, f + 1800));
for (const u of ["https://jobs.jobvite.com/payscale/search?q=&l=", "https://jobs.jobvite.com/payscale/search", "https://jobs.jobvite.com/payscale/jobs/alljobs", "https://jobs.jobvite.com/neogenomics/search?q=&l=", "https://jobs.jobvite.com/neogenomics/search?q=&l=&p=1", "https://jobs.jobvite.com/iboss/search?q=&l=", "https://jobs.jobvite.com/src-inc/search?q=&l="]) {
  const [s, url, t] = await get(u);
  const links = new Set([...t.matchAll(/href="(\/[A-Za-z0-9-]+\/job\/[A-Za-z0-9]+)/g)].map((m) => m[1]));
  const pag = [...new Set([...t.matchAll(/href="([^"]*[?&]p=\d+[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))].slice(0, 6);
  const cnt = /(\d+)\s*(?:-|–)\s*(\d+)\s*of\s*(\d+)/.exec(t);
  console.log(`=== ${u} -> ${s} ${url} len=${t.length} links=${links.size} pag=${JSON.stringify(pag)} count=${cnt?.[0]}`);
  await sleep(1000);
}
const t = (await get("https://jobs.jobvite.com/neogenomics/search?q=&l="))[2]; const i = t.indexOf("jv-pagination"); console.log("PAGHTML", i >= 0 ? t.slice(i - 100, i + 1500) : "none");
