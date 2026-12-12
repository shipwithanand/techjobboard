// Temporary: live check of the iCIMS reader from GitHub Actions (removed before merge).
import { execSync } from "node:child_process";
import { fetchIcims, icimsName, listIcimsPostings } from "../lib/server/ats/icims";
import { UA } from "../lib/server/ats/types";
import { fromCommonCrawl } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";

async function main() {
  // Why did careers-axway answer 403? Compare clients.
  for (const path of ["robots.txt", "sitemap.xml"]) {
    const u = `https://careers-axway.icims.com/${path}`;
    for (const [label, headers] of [["node UA only", { "user-agent": UA }], ["node + accept xml", { "user-agent": UA, accept: "application/xml,text/xml", "accept-language": "en-US" }], ["node no UA", {}]] as const) {
      const r = await fetch(u, { headers: headers as Record<string, string> }).catch((e) => e as Error);
      console.log(`${path} ${label}: ${r instanceof Error ? r.message : `${r.status} server=${r.headers.get("server")} via=${r.headers.get("via")}`}`);
    }
    console.log(`${path} curl: ${execSync(`curl -s -o /dev/null -w "%{http_code}" -A "${UA}" ${u}`).toString()}`);
  }
  const found = await fromCommonCrawl({ crawls: 1, maxPages: 17, patterns: ["*.icims.com"], log: console.log, deadline: Date.now() + 6 * 60_000 });
  console.log(`CC: ${found.length} boards`);
  const rows: [string, number, number][] = [];
  const t0 = Date.now();
  for (const c of found.slice(0, 400)) {
    if (Date.now() - t0 > 6 * 60_000) break;
    try {
      const l = await listIcimsPostings(c.board);
      const { classifyFamily } = await import("../lib/server/classify");
      rows.push([c.board, l.length, l.filter((p) => classifyFamily(p.title)).length]);
    } catch (e) {
      rows.push([c.board, -1, 0]);
      if (!/404/.test((e as Error).message)) console.log(`${c.board}: ${(e as Error).message}`);
    }
  }
  const ok = rows.filter((r) => r[1] >= 0);
  console.log(`listed ${rows.length}: ok ${ok.length}, failed ${rows.length - ok.length}; with 3+ sw titles: ${ok.filter((r) => r[2] >= 3).length}; with 10+: ${ok.filter((r) => r[2] >= 10).length}`);
  const top = ok.sort((a, b) => b[2] - a[2]).slice(0, 15);
  console.log("top: " + top.map((r) => `${r[0]} ${r[2]}/${r[1]}`).join(", "));
  for (const [b] of top.slice(0, 3)) {
    const t = Date.now();
    const got = await fetchIcims(b);
    const norm = got.map((p) => normalize(p, b)).filter(Boolean);
    console.log(`${b}: name=${await icimsName(b)} read=${got.length} normalized(US sw)=${norm.length} ${Date.now() - t}ms`);
    for (const p of got.slice(0, 4)) console.log(`   ${p.title} | ${p.locations.join(" / ")} | ${p.employmentType} | pay=${p.pay} | posted=${p.postedAt?.toISOString()} | desc=${p.html.length}ch`);
  }
}
main();
