// Embeds open jobs that have no embedding yet (AI matching, meaning-based order). Runs in GitHub
// Actions after each collection when the repository variable AI_READ_JOBS=1 and the
// VOYAGE_API_KEY secret are set.
//   DATABASE_URL=... VOYAGE_API_KEY=... npm run embed-jobs
import { embedNewJobs } from "../lib/server/embed";
import { db } from "../lib/server/db";

embedNewJobs({ budgetMs: Number(process.env.EMBED_BUDGET_MINUTES ?? 8) * 60_000 })
  .then((s) => {
    console.log(JSON.stringify(s, null, 2));
    if (s.stopped === "too many failures") process.exitCode = 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
