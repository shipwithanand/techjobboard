// Tell Bing (IndexNow) and Google (Indexing API) which job pages opened or closed since the last run.
// Runs in GitHub Actions after the collector. Env: DATABASE_URL, SITE_URL, GOOGLE_INDEXING_KEY (optional).
import { db, readyDb } from "../lib/server/db";
import { pingSearchEngines } from "../lib/server/search-ping";
import { siteUrl } from "../lib/server/site";

readyDb()
  .then((sql) => pingSearchEngines(sql, siteUrl()))
  .then((s) => {
    console.log(JSON.stringify(s, null, 2));
    if (s.google.error) console.log(`::warning::${s.google.error}`);
    if (s.indexnow.error) console.log(`::warning::${s.indexnow.error}`);
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db().end());
