const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "follow" }); return [r.status, r.url, await r.text()]; };
const show = (label, [s, url, t], n = 3000) => console.log(`=== ${label} ${s} ${url} len=${t.length}\n${t.slice(0, n)}\n`);
show("robots", await get("https://jobs.jobvite.com/robots.txt"), 800);
for (const c of ["ninjaone", "egnyte"]) {
  const l = await get(`https://jobs.jobvite.com/${c}/jobs`);
  const t = l[2];
  console.log(`=== list ${c} ${l[0]} ${l[1]} len=${t.length}`);
  const i = t.indexOf("/job/");
  console.log(t.slice(Math.max(0, i - 2500), i + 2500));
  const links = [...new Set([...t.matchAll(/\/[a-z0-9-]+\/job\/([A-Za-z0-9]+)/g)].map((m) => m[0]))];
  console.log("LINKS", links.length, links.slice(0, 5));
  console.log("PAGING", [...t.matchAll(/[?&]p=\d+|page=\d+|alljobs|jv-pagination[^>]*/g)].slice(0, 5).map((m) => m[0]));
  if (links[0]) {
    const j = await get(`https://jobs.jobvite.com${links[0]}`);
    const ld = /<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/i.exec(j[2]);
    console.log(`=== job ${j[0]} len=${j[2].length} LD=${!!ld}\n${ld ? ld[1].slice(0, 2500) : j[2].slice(0, 2500)}`);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
show("alljobs", await get("https://jobs.jobvite.com/ninjaone/search?nl=0&p=1"), 200);
show("feed", await get("https://jobs.jobvite.com/ninjaone/jobs/alljobs"), 300);
