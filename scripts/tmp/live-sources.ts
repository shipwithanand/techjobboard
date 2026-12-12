// Temporary live check from GitHub Actions (removed before merge).
import { listAmazon, mapAmazon, AMAZON_CATEGORIES } from "../../lib/server/ats/amazon";
import { fetchEightfold, listEightfold } from "../../lib/server/ats/eightfold";
import { boardFromUrl } from "../../lib/server/discovery";
import { normalize } from "../../lib/server/normalize";
import { classifyFamily } from "../../lib/server/classify";

const now = new Date();
async function main() {
  // Amazon: per category, then all together.
  let t0 = Date.now();
  for (const c of AMAZON_CATEGORIES) {
    const jobs = await listAmazon([c]);
    const tech = jobs.map(mapAmazon).map((p) => normalize(p, "amazon", now)).filter(Boolean);
    console.log(`amazon ${c}: ${jobs.length} US jobs, ${tech.length} kept as software`);
  }
  const all = (await listAmazon()).map(mapAmazon);
  const kept = all.map((p) => normalize(p, "amazon", now)).filter(Boolean);
  console.log(`amazon total: ${all.length} listed, ${kept.length} kept, ${all.filter((p) => p.pay).length} with pay, ${Math.round((Date.now() - t0) / 1000)}s`);
  console.log("amazon sample:", JSON.stringify(kept.slice(0, 2).map((j: any) => ({ t: j.title, loc: j.locations ?? j.location, pay: [j.payMin, j.payMax], fam: j.family, lvl: j.level, posted: j.postedAt }))));
  const dropped = all.filter((p) => !normalize(p, "amazon", now)).slice(0, 25).map((p) => p.title);
  console.log("amazon dropped titles sample:", JSON.stringify(dropped));

  // Microsoft on Eightfold: full list, 20 descriptions.
  t0 = Date.now();
  const ms = "apply.careers.microsoft.com|microsoft.com";
  const l = await listEightfold(ms);
  console.log(`microsoft list: ${l.items.length} US of count ${l.count}, truncated=${l.truncated}, tech titles ${l.items.filter((p) => classifyFamily(p.name, p.department)).length}, ${Math.round((Date.now() - t0) / 1000)}s`);
  process.env.EIGHTFOLD_MAX_DETAILS = "20";
  t0 = Date.now();
  const posts = await fetchEightfold(ms);
  const nk = posts.map((p) => normalize(p, "microsoft", now)).filter(Boolean);
  console.log(`microsoft fetch: ${posts.length} postings, ${nk.length} kept, ${posts.filter((p) => p.html).length} with descriptions, ${Math.round((Date.now() - t0) / 1000)}s`);
  console.log("microsoft sample:", JSON.stringify(nk.slice(0, 3).map((j: any) => ({ t: j.title, pay: [j.payMin, j.payMax], fam: j.family, setting: j.workSetting ?? j.setting, posted: j.postedAt }))));

  // Eightfold boards in Common Crawl.
  const boards = new Set<string>();
  for (let page = 0; page < 3; page++) {
    const r = await fetch(`https://index.commoncrawl.org/CC-MAIN-2026-47-index?url=*.eightfold.ai&output=json&fl=url&filter=~url:.*domain=.*&page=${page}`, { headers: { "user-agent": "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)" } });
    if (!r.ok) { console.log(`cc page ${page}: HTTP ${r.status}`); continue; }
    for (const line of (await r.text()).split("\n")) {
      try { const b = boardFromUrl(JSON.parse(line).url); if (b) boards.add(b.board); } catch {}
    }
    await new Promise((s) => setTimeout(s, 2000));
  }
  console.log(`eightfold boards in CC: ${boards.size}: ${[...boards].slice(0, 80).join(" ")}`);
  let n = 0;
  for (const b of boards) {
    if (n++ >= 40) break;
    try {
      const x = await listEightfold(b);
      console.log(`  ${b}: ${x.items.length} US jobs (count ${x.count}), tech titles ${x.items.filter((p) => classifyFamily(p.name, p.department)).length}`);
    } catch (e) {
      console.log(`  ${b}: ${(e as Error).message}`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
