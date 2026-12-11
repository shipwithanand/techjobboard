// Company discovery, run by .github/workflows/discover-companies.yml (or by hand):
//   DATABASE_URL=... npm run discover -- crawl            add boards from Common Crawl + open-jobs-data
//   DATABASE_URL=... npm run discover -- verify           check due candidates, promote boards with 3+ US tech jobs
//   DATABASE_URL=... npm run discover -- import file.csv  add boards from a CSV (columns: ats, board, name)
// Env: VERIFY_BUDGET_MINUTES (default 20), VERIFY_LIMIT (default 3000), CC_CRAWLS (1), CC_MAX_PAGES (300), MAX_DB_MB (700),
//      CC_PATTERNS (comma-separated URL patterns, e.g. "jobs.gem.com/*,ats.rippling.com/*", to crawl only those).
import { readFileSync } from "node:fs";
import { db } from "../lib/server/db";
import { addCandidates, fromCommonCrawl, fromCsv, fromOpenJobsData, runVerifier } from "../lib/server/discovery";

const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function main() {
  const sql = db();
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "crawl") {
    try {
      const ojd = await fromOpenJobsData();
      log(`open-jobs-data: ${ojd.length} boards, ${await addCandidates(sql, ojd, "open-jobs-data")} new`);
    } catch (e) {
      log(`open-jobs-data failed: ${(e as Error).message}`);
    }
    const patterns = process.env.CC_PATTERNS?.split(",").map((s) => s.trim()).filter(Boolean);
    const cc = await fromCommonCrawl({ crawls: Number(process.env.CC_CRAWLS || 1), maxPages: Number(process.env.CC_MAX_PAGES || 300), patterns: patterns?.length ? patterns : undefined, log });
    log(`common crawl: ${cc.length} boards, ${await addCandidates(sql, cc, "common-crawl")} new`);
  } else if (cmd === "import") {
    if (!arg) throw new Error("usage: npm run discover -- import file.csv [source]");
    const list = fromCsv(readFileSync(arg, "utf8"));
    const source = process.argv[4] ?? "csv";
    log(`${arg}: ${list.length} boards, ${await addCandidates(sql, list, source)} new`);
  } else if (cmd === "verify") {
    const s = await runVerifier({ budgetMs: Number(process.env.VERIFY_BUDGET_MINUTES ?? 20) * 60_000, limit: Number(process.env.VERIFY_LIMIT ?? 3000) });
    log(`checked ${s.checked}: ${s.promoted.length} went live, ${s.fewJobs} too few US tech jobs, ${s.dead} dead, ${s.errors} errors, ${s.rateLimited ?? 0} rate-limited; ${s.remaining} still due; db ${s.dbMb} MB${s.stopped ? `; stopped: ${s.stopped}` : ""}${s.paused?.length ? `; left for next run after repeated 429s: ${s.paused.join(", ")}` : ""}`);
    if (s.promoted.length) log(`live now: ${s.promoted.join(", ")}`);
  } else {
    throw new Error("usage: npm run discover -- crawl | verify | import file.csv");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
