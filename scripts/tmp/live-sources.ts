// Temporary diagnostic (removed before merge): how Eightfold sites answer from GitHub Actions.
const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const urls = [
  "https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&query=&location=United%20States&start=0&sort_by=timestamp&profession=software%20engineering",
  "https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&query=&location=United%20States&start=0&sort_by=timestamp&filter_profession=software%20engineering",
  "https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&query=&location=United%20States&start=0&sort_by=timestamp",
];
async function main() {
  for (let round = 0; round < 6; round++) {
    for (const u of urls) {
      const t0 = Date.now();
      try {
        const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json,text/html" } });
        const body = await r.text();
        const h = ["retry-after", "server", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "cf-ray", "x-azure-ref", "x-cache"].map((k) => `${k}=${r.headers.get(k)}`).filter((x) => !x.endsWith("null")).join(" ");
        const m = /"count": (\d+)/.exec(body);
        const f = /"appliedFilters": (\{[^}]*\})/.exec(body);
        console.log(`R${round} ${r.status} ${Date.now() - t0}ms ${u.slice(110)} | count=${m?.[1]} filters=${f?.[1]} | ${r.status !== 200 ? body.slice(0, 80) : ""}`);
      } catch (e) {
        console.log(`R${round} ERR ${u} ${(e as Error).message}`);
      }
      await new Promise((s) => setTimeout(s, 8000));
    }
  }
}
main();
