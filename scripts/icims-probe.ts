// Temporary: live check of the iCIMS reader from GitHub Actions (removed before merge).
import { fetchIcims, icimsName, listIcimsPostings } from "../lib/server/ats/icims";
import { fromCommonCrawl } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";

async function main() {

  for (const b of ["careers-axway", "careers-australia-atlassian", "careers-application-racker", "careers-bluehalo", "careers-asurion"]) {
    const t0 = Date.now();
    try {
      const list = await listIcimsPostings(b);
      const got = await fetchIcims(b);
      const norm = got.map((p) => normalize(p, b)).filter(Boolean);
      console.log(`${b}: name=${await icimsName(b)} sitemap=${list.length} titleKept=${got.length} normalized(US sw)=${norm.length} ${Date.now() - t0}ms`);
      for (const p of got.slice(0, 3)) console.log(`   ${p.title} | ${p.locations.join(" / ")} | ${p.employmentType} | pay=${p.pay} | posted=${p.postedAt?.toISOString()} | desc=${p.html.length}ch`);
    } catch (e) {
      console.log(`${b}: ERROR ${(e as Error).message} ${Date.now() - t0}ms`);
    }
  }
  const found = await fromCommonCrawl({ crawls: 1, maxPages: 4, patterns: ["*.icims.com"], log: console.log, onBatch: async (l) => console.log(`saved batch of ${l.length}`) });
  console.log(`CC sample: ${found.length} boards, e.g. ${found.slice(0, 10).map((c) => c.board).join(", ")}`);

}
main();
