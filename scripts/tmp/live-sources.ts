// Temporary diagnostic (removed before merge): how Eightfold sites answer from GitHub Actions.
const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";
const urls = [
  "https://apply.careers.microsoft.com/robots.txt",
  "https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&query=&location=United%20States&start=0&sort_by=timestamp&profession=software%20engineering",
  "https://apply.careers.microsoft.com/careers?domain=microsoft.com",
  "https://hp.eightfold.ai/api/pcsx/search?domain=hp.com&query=&location=United%20States&start=0",
  "https://ralliant.eightfold.ai/api/pcsx/search?domain=ralliant.com&query=&location=United%20States&start=0",
];
async function main() {
  for (let round = 0; round < 3; round++) {
    for (const u of urls) {
      const t0 = Date.now();
      try {
        const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json,text/html" } });
        const body = await r.text();
        const h = ["retry-after", "server", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "cf-ray", "x-azure-ref", "x-cache"].map((k) => `${k}=${r.headers.get(k)}`).filter((x) => !x.endsWith("null")).join(" ");
        console.log(`R${round} ${r.status} ${Date.now() - t0}ms ${u.slice(8, 70)} | ${h} | ${body.slice(0, 160).replace(/\s+/g, " ")}`);
      } catch (e) {
        console.log(`R${round} ERR ${u} ${(e as Error).message}`);
      }
      await new Promise((s) => setTimeout(s, 5000));
    }
  }
}
main();
