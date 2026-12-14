// Run the collector outside Vercel: from GitHub Actions (on its schedule) or your machine.
//   DATABASE_URL=... npm run collect                 every company that is due
//   DATABASE_URL=... npm run collect -- stripe,figma just these, even if not due
// Env: COLLECT_BUDGET_MINUTES (default 30), REFRESH_ALL=1 to rewrite every open job
// (after adding a field to normalize(); bumping NORMALIZE_VERSION does the same).
import { runCollector } from "../lib/server/collector";
import { db } from "../lib/server/db";

const only = process.argv[2]?.split(",").filter(Boolean);
const minutes = Number(process.env.COLLECT_BUDGET_MINUTES ?? 30);
runCollector({
  trigger: process.env.GITHUB_ACTIONS ? "github-actions" : "cli",
  budgetMs: minutes * 60_000,
  only,
  force: !!only,
  refresh: process.env.REFRESH_ALL === "1",
})
  .then((s) => {
    console.log(JSON.stringify(s, null, 2));
    if (s.failed && !s.ok) process.exitCode = 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
