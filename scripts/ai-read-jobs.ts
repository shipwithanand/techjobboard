// Has the AI read open jobs it hasn't read yet (AI matching). Runs in GitHub Actions after each
// collection when the repository variable AI_READ_JOBS=1 and the ANTHROPIC_API_KEY secret are set.
//   DATABASE_URL=... ANTHROPIC_API_KEY=... npm run ai-read-jobs
// Env: AI_READ_PER_RUN (default 1500), AI_READ_BUDGET_MINUTES (default 20), AI_DAILY_CALLS (default 4000)
import { readNewJobs } from "../lib/server/ai-jobs";
import { db } from "../lib/server/db";

readNewJobs({ budgetMs: Number(process.env.AI_READ_BUDGET_MINUTES ?? 20) * 60_000 })
  .then((s) => {
    console.log(JSON.stringify(s, null, 2));
    if (s.stopped === "too many failures") process.exitCode = 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
