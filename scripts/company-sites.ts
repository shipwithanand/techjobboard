// Fills in missing company websites (for logos). Runs nightly before "Read company profiles".
//   DATABASE_URL=... npm run company-sites      Env: MAX_SITES (300), SITES_BUDGET_MINUTES (15)
import { fillCompanySites } from "../lib/server/company-sites";
import { db } from "../lib/server/db";

fillCompanySites({ max: Number(process.env.MAX_SITES ?? 300), budgetMs: Number(process.env.SITES_BUDGET_MINUTES ?? 15) * 60_000 })
  .then((s) => console.log(JSON.stringify(s, null, 2)))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
