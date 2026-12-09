// Run the collector from your machine: DATABASE_URL=... npm run collect [-- stripe,figma]
import { runCollector } from "../lib/server/collector";
import { db } from "../lib/server/db";

const only = process.argv[2]?.split(",").filter(Boolean);
runCollector({ trigger: "cli", budgetMs: 30 * 60_000, only, force: !!only })
  .then((s) => console.log(JSON.stringify(s, null, 2)))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
