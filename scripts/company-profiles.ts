// Reads company profiles (what the company does, facts, perks) and their recent news for the
// company page's About tab. Runs nightly in GitHub Actions ("Read company profiles"); only
// companies that are due are read, so most nights touch a few hundred at most.
//   DATABASE_URL=... ANTHROPIC_API_KEY=... npm run company-profiles
// Env: MAX_PROFILES (300), MAX_NEWS (300), PROFILE_BUDGET_MINUTES (50), AI_COMPANY_DAILY_CALLS (1500)
import { readCompanyProfiles } from "../lib/server/company-profiles";
import { db } from "../lib/server/db";

readCompanyProfiles({
  maxProfiles: Number(process.env.MAX_PROFILES ?? 300),
  maxNews: Number(process.env.MAX_NEWS ?? 300),
  budgetMs: Number(process.env.PROFILE_BUDGET_MINUTES ?? 50) * 60_000,
})
  .then((s) => {
    console.log(JSON.stringify(s, null, 2));
    if (s.stopped && s.stopped !== "time budget") process.exitCode = 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
