const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "follow" }); return [r.status, r.url, await r.text()]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const u of ["https://jobs.jobvite.com/ninjaone", "https://jobs.jobvite.com/ninjaone/", "https://jobs.jobvite.com/ninjaone/search", "https://jobs.jobvite.com/ninjaone/job/ovbxAfwx",
  "https://jobs.jobvite.com/payscale/jobs", "https://jobs.jobvite.com/curriculumassociates/jobs", "https://jobs.jobvite.com/neogenomics/jobs", "https://jobs.jobvite.com/src-inc/jobs", "https://jobs.jobvite.com/iboss/jobs", "https://jobs.jobvite.com/parts-town/jobs"]) {
  const [s, url, t] = await get(u);
  const links = new Set([...t.matchAll(/href="(\/[A-Za-z0-9-]+\/job\/[A-Za-z0-9]+)/g)].map((m) => m[1]));
  const pag = [...t.matchAll(/href="([^"]*[?&]p=\d+[^"]*)"/g)].map((m) => m[1]).slice(0, 4);
  const cls = [...new Set([...t.matchAll(/class="(jv-[a-z-]+)/g)].map((m) => m[1]))].slice(0, 25);
  console.log(`=== ${u} -> ${s} ${url} len=${t.length} links=${links.size} pag=${JSON.stringify(pag)}\n  classes=${cls.join(",")}`);
  if (u.endsWith("ovbxAfwx")) { const ld = /ld\+json[^>]*>([\s\S]*?)<\/script>/i.exec(t); console.log("LD", ld ? ld[1].replace(/"description":\s*"(?:[^"\\]|\\.)*"/, '"description":"…"').slice(0, 2500) : "none"); const back = [...t.matchAll(/href="(\/ninjaone[^"]*)"/g)].map((m) => m[1]).slice(0, 10); console.log("BACKLINKS", back); }
  if (u.includes("curriculum")) { const i = t.indexOf("jv-pagination"); console.log("PAGHTML", i >= 0 ? t.slice(i - 200, i + 1500) : "none"); }
  await sleep(1000);
}
