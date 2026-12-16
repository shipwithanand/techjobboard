// Company discovery, run by .github/workflows/discover-companies.yml (or by hand):
//   DATABASE_URL=... npm run discover -- crawl            add boards from Common Crawl + open-jobs-data
//   DATABASE_URL=... npm run discover -- verify           check due candidates, promote boards with 3+ US tech jobs
//   DATABASE_URL=... npm run discover -- careersites      add employer career sites (JobPosting markup) from Web Data Commons
//   DATABASE_URL=... npm run discover -- import file.csv  add boards from a CSV (columns: ats, board, name)
// Env: VERIFY_BUDGET_MINUTES (default 20), VERIFY_LIMIT (default 20000), VERIFY_CONCURRENCY (12), VERIFY_MAX_PER_ATS (3), CC_CRAWLS (1), CC_MAX_PAGES (300), MAX_DB_MB (3000),
//      CC_BUDGET_MINUTES (150: stop reading the index after this and keep what was found),
//      CC_PATTERNS (comma-separated URL patterns, e.g. "jobs.gem.com/*,ats.rippling.com/*", to crawl only those).
import { readFileSync } from "node:fs";
import { db } from "../lib/server/db";
import { addCandidates, fromCommonCrawl, fromCsv, fromJobPostingSites, fromOpenJobsData, runVerifier } from "../lib/server/discovery";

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
    // Boards are saved every few index pages and after each crawl/pattern, so a run cut short keeps what it found.
    let added = 0;
    const cc = await fromCommonCrawl({
      crawls: Number(process.env.CC_CRAWLS || 1),
      maxPages: Number(process.env.CC_MAX_PAGES || 300),
      patterns: patterns?.length ? patterns : undefined,
      deadline: Date.now() + Number(process.env.CC_BUDGET_MINUTES || 150) * 60_000,
      onBatch: async (list) => (added += await addCandidates(sql, list, "common-crawl")),
      log,
    });
    log(`common crawl: ${cc.length} boards, ${added} new`);
  } else if (cmd === "careersites") {
    // Employer career sites with JobPosting markup (Web Data Commons list, or CAREERSITE_LIST_URL).
    const list = await fromJobPostingSites(log);
    log(`career sites: ${list.length} hosts, ${await addCandidates(sql, list, "web-data-commons")} new`);
  } else if (cmd === "import") {
    if (!arg) throw new Error("usage: npm run discover -- import file.csv [source]");
    const list = fromCsv(readFileSync(arg, "utf8"));
    const source = process.argv[4] ?? "csv";
    log(`${arg}: ${list.length} boards, ${await addCandidates(sql, list, source)} new`);
  } else if (cmd === "verify") {
    const s = await runVerifier({ budgetMs: Number(process.env.VERIFY_BUDGET_MINUTES ?? 20) * 60_000, limit: Number(process.env.VERIFY_LIMIT ?? 20000) });
    log(`checked ${s.checked}: ${s.promoted.length} went live, ${s.fewJobs} too few US tech jobs, ${s.dead} dead, ${s.errors} errors, ${s.rateLimited ?? 0} rate-limited; ${s.remaining} still due; db ${s.dbMb} MB${s.stopped ? `; stopped: ${s.stopped}` : ""}${s.paused?.length ? `; left for next run after repeated 429s: ${s.paused.join(", ")}` : ""}`);
    if (s.promoted.length) log(`live now: ${s.promoted.join(", ")}`);
    for (const [ats, x] of Object.entries(s.byAts ?? {}).sort((a, b) => b[1].checked - a[1].checked))
      log(`  ${ats}: ${x.checked} checked, ${x.live} live, ${x.checked ? (x.seconds / x.checked).toFixed(1) : 0} s per board${x.timeouts ? `, ${x.timeouts} timed out` : ""}`);
  } else {
    throw new Error("usage: npm run discover -- crawl | careersites | verify | import file.csv");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
