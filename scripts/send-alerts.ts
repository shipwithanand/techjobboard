// Send due alert emails from your machine or GitHub Actions.
//   DATABASE_URL=... npm run send-alerts                 dry run unless RESEND_API_KEY is set
//   DATABASE_URL=... npm run send-alerts -- --dry        build emails, print subjects, send nothing
//   DATABASE_URL=... npm run send-alerts -- you@x.com    only this person
import { runAlertEmails } from "../lib/server/alerts";
import { db } from "../lib/server/db";

const args = process.argv.slice(2);
runAlertEmails({ dryRun: args.includes("--dry") ? true : undefined, onlyEmail: args.find((a) => a.includes("@")), budgetMs: 10 * 60_000 })
  .then((s) => console.log(JSON.stringify(s, null, 2)))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
