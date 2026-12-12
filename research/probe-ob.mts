import { fetchOracle, listOracle, oracleName } from "../lib/server/ats/oracle.ts";
import { fetchBamboohr, listBamboohr } from "../lib/server/ats/bamboohr.ts";

const raw = async (url: string) => {
  const r = await fetch(url, { headers: { "user-agent": "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)", accept: "application/json" } });
  const t = await r.text();
  return `${r.status} ${t.slice(0, 1500)}`;
};

for (const board of ["ebuu.fa.ap1.oraclecloud.com|CX", "hcbt.fa.em2.oraclecloud.com|CX", "edte.fa.em2.oraclecloud.com|CX_1", "eeho.fa.us2.oraclecloud.com|CX_45001"]) {
  const t0 = Date.now();
  try {
    const [host, site] = board.split("|");
    console.log("RAW LIST", board, await raw(`https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(`findReqs;siteNumber=${site},facetsList=NONE,limit=2,offset=0,sortBy=POSTING_DATES_DESC`)}`));
    const l = await listOracle(board);
    console.log("LIST", board, l.total, l.items.length, JSON.stringify(l.items.slice(0, 2)));
    const id = l.items[0]?.Id;
    if (id) console.log("RAW DETAIL", await raw(`https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?onlyData=true&expand=all&finder=${encodeURIComponent(`ById;Id="${id}",siteNumber=${site}`)}`));
    console.log("NAME", await oracleName(board));
    const p = await fetchOracle(board, {});
    console.log("FETCH", board, p.length, (p as { feedSize?: number }).feedSize, JSON.stringify(p.slice(0, 2).map((x) => ({ ...x, html: x.html.slice(0, 200) }))), `${Date.now() - t0} ms`);
  } catch (e) {
    console.log("ERR", board, String(e), `${Date.now() - t0} ms`);
  }
}
for (const board of ["1010games", "diligentpharma", "wealthfront", "nuvolo"]) {
  const t0 = Date.now();
  try {
    console.log("RAW BLIST", board, await raw(`https://${board}.bamboohr.com/careers/list`));
    const l = await listBamboohr(board);
    console.log("BLIST", board, JSON.stringify(l).slice(0, 800));
    const p = await fetchBamboohr(board, {});
    console.log("BFETCH", board, p.length, JSON.stringify(p.slice(0, 2).map((x) => ({ ...x, html: x.html.slice(0, 200) }))), `${Date.now() - t0} ms`);
  } catch (e) {
    console.log("ERR", board, String(e), `${Date.now() - t0} ms`);
  }
}
