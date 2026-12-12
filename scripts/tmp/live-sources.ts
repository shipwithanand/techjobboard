// Temporary live check from GitHub Actions (removed before merge).
import { fetchEightfold, listEightfold } from "../../lib/server/ats/eightfold";
import { boardFromUrl } from "../../lib/server/discovery";
import { normalize } from "../../lib/server/normalize";
import { classifyFamily } from "../../lib/server/classify";

const now = new Date();
async function main() {
  let t0 = Date.now();
  const ms = "apply.careers.microsoft.com|microsoft.com";
  try {
    const posts = await fetchEightfold(ms);
    const nk = posts.map((p) => normalize(p, "microsoft", now)).filter(Boolean);
    console.log(`microsoft fetch: ${posts.length} postings, feed ${(posts as any).feedSize}, ${nk.length} kept, ${posts.filter((p) => p.html).length} with descriptions, ${Math.round((Date.now() - t0) / 1000)}s`);
    console.log("microsoft sample:", JSON.stringify(nk.slice(0, 3).map((j: any) => ({ t: j.title, pay: [j.payMin, j.payMax], fam: j.family, setting: j.workSetting ?? j.setting, loc: j.locations }))));
  } catch (e) {
    console.log(`microsoft failed after ${Math.round((Date.now() - t0) / 1000)}s: ${(e as Error).message}`);
  }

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
    if (n++ >= 25) break;
    t0 = Date.now();
    try {
      const x = await listEightfold(b);
      console.log(`  ${b}: ${x.items.length} US jobs (count ${x.count}), tech titles ${x.items.filter((p) => classifyFamily(p.name, p.department)).length}, ${Math.round((Date.now() - t0) / 1000)}s`);
    } catch (e) {
      console.log(`  ${b}: ${(e as Error).message}`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
