# TechJobBoard

Free tech job search. Every job comes straight from the employer's hiring system (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday, Gem, Rippling, Recruitee, iCIMS, Eightfold, Oracle Recruiting Cloud, BambooHR, Jobvite, plus Amazon's own job site) and is checked live.

Next.js app (UI + jobs API + job collector) for Vercel, with Postgres (Neon). Without a database it runs on **sample data**. Signed-out visitors keep saved jobs in the browser (localStorage); signing in (email link or Google, via Better Auth) copies them into Postgres and syncs them across devices.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no `DATABASE_URL` the site shows sample data.

To run against a real database locally, copy `.env.example` to `.env.local`, set `DATABASE_URL`, then `npm run collect` (all companies) or `npm run collect -- stripe,figma`.

## How jobs get in

```
GitHub Actions "Collect jobs" (weekly, Mondays) ── npm run collect  (falls back to GET /api/cron/collect without a DATABASE_URL secret)
                                   │  lease in Postgres: never two runs at once
                                   │  picks companies whose next_check_at is due, 6 at a time, 150 min budget
                                   ▼
              Greenhouse / Lever / Ashby / Workable / SmartRecruiters / Workday / Gem / Rippling / Recruitee / Eightfold / Oracle / BambooHR / amazon.jobs public APIs, Jobvite career pages, iCIMS sitemaps + job pages (lib/server/ats/*)
                                   ▼
   normalize (lib/server/normalize.ts, classify.ts, text.ts, location.ts)
     title, family, level, years, Remote/Hybrid/Onsite, location, USD pay, must/nice skills,
     on-call, responsibilities, requirements, visa sponsorship, employment type, clearance, apply URL, posted date
     non-tech roles (sales, recruiting, PM, design, mechanical...) are dropped
     US only for now: jobs with no US location are dropped (US_ONLY=0 turns this off)
                                   ▼
   Postgres (lib/server/schema.ts)
     upsert on (company, ATS job id); unchanged postings aren't rewritten (content hash + NORMALIZE_VERSION)
     jobs missing from the feed are closed at once; they re-open if they come back; deleted 14 days after closing
     a role closed and re-posted keeps its first posted date; reposts of open roles are hidden (duplicate_of)
     an empty feed only closes jobs on the second empty result in a row
     tier from open US tech jobs: hot (20+), warm (3-19), cold (<3); with the weekly run all are due every time
     boards that 404 three times are switched off; failing boards back off 1.5 h → 24 h
                                   ▼
   GET /api/jobs  (lib/server/jobs.ts): open, non-duplicate jobs only, Postgres full-text search + filters
   /status        run history, tiers, discovery counts, DB size, failing boards, sudden drops
```

"Verified X ago" on each job is the company's last successful check: every open job was seen live on the ATS then.

**Adding a field to jobs**: read it in `normalize()`, add the column in `schema.ts`, bump `NORMALIZE_VERSION`. The next run rewrites every open job (or run "Collect jobs" by hand with *refresh* ticked).

## How companies get in

```
Discover companies workflow (by hand only since Dec 23, 2026)
  crawl (tick the box): Common Crawl URL index + open-jobs-data list ─> board_candidates (status new)
  verify:  fetches each due candidate's board
             3+ open US software jobs ─> companies (source 'discovered'), collected right away
             fewer, 404, errors      ─> few_jobs / dead / error, retried after 30 days
             stops promoting when the database passes MAX_DB_MB (700)
```

`npm run discover -- crawl | verify | import file.csv` runs the same steps by hand. The CSV needs `ats` and `board` columns (`platform`/`slug` also work) and an optional `name`.

**Starter list**: `lib/server/companies.ts` (about 120 companies) is still upserted on every cold start, with stage and industry. Board names come from the careers URL (see the comment in that file).

**Tuning the classifier**: rules are regexes in `lib/server/classify.ts`; add a case to `tests/classify.test.ts` when you change one.

## Deploy on Vercel

1. **Database**: Vercel project → Storage (Marketplace) → Neon → create and connect it. That sets `DATABASE_URL`. Use the pooled connection string if you set it by hand. Tables are created automatically on the first collector run.
2. **CRON_SECRET**: Vercel project → Settings → Environment Variables → add `CRON_SECRET` (any long random string, e.g. `openssl rand -hex 32`) for Production. Redeploy.
3. **Schedule and discovery**: GitHub repo → Settings → Secrets and variables → Actions → add `DATABASE_URL` (the same Neon connection string as in Vercel). `Collect jobs` then runs in Actions every Monday morning (see `collect-jobs.yml`, also for how to go back to several runs a day); `Discover companies` runs only by hand. Run each once from the Actions tab. Without `DATABASE_URL`, `Collect jobs` calls the site instead and needs `SITE_URL` and `CRON_SECRET` (same value as in Vercel). Pushes to `claude/**` branches don't build a Vercel preview (`vercel.json`); to preview one: Vercel → Deployments → Create Deployment.
4. Check `/status` after the first run.

No Redis is needed: the run lease and the per-company schedule live in Postgres.

## Accounts

Sign-in uses [Better Auth](https://better-auth.com) inside this app (no per-user fees): passwordless email links sent with Resend, plus "Continue with Google" when `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set. Tables: `auth_*` (users, sessions, sign-in tokens, rate limits) and `user_saved_jobs`, `user_hidden_companies`, `user_alerts`, created on first use (`lib/server/users.ts`).

- `lib/server/auth.ts` config, `app/api/auth/[...all]` its routes, `app/api/me` the signed-in person's data.
- The email links to `/login/verify`, which has a button, so mail scanners that open links don't use up the one-time token.
- On the first sign-in in a browser, what was saved there while signed out is copied into the account (the account wins on conflicts). Signing out clears this browser's copy.
- Env vars: see `.env.example`. Locally without `RESEND_API_KEY`, the link is printed in the dev server's terminal.

## Alert emails

One email per person holding every alert that has new jobs (template: `lib/alert-email.ts`, sender: `lib/server/alerts.ts`).

- After each `Collect jobs` run the workflow calls `/api/cron/alerts` on the site (needs `SITE_URL` + `CRON_SECRET` GitHub secrets). Instant alerts go every run; daily ones on the first run after 7:00 AM Eastern; weekly ones Monday after 7:00 AM. With the weekly collection, everyone gets at most one email, on Monday.
- "New" means first seen by the collector since the alert's last email, and posted in the last 14 days. No new jobs, no email.
- Stays within Resend's free plan: at most `ALERT_EMAILS_PER_DAY` (80) a day and `ALERT_EMAILS_PER_MONTH` (2700) per 30 days; daily/weekly go first, the rest wait for the next run.
- Links in the email: job pages, the alert's search, `/email/settings?f=…` (frequency / unsubscribe, confirmed with a button) and a one-click `List-Unsubscribe` header → `POST /api/email/unsubscribe`. Links are signed with `BETTER_AUTH_SECRET`.
- Sender address: `ALERTS_FROM`, else `EMAIL_FROM` with `login@` swapped for `alerts@`.
- Reply-To on every email: `EMAIL_REPLY_TO`, else `hello@techjobboard.dev` (`NEXT_PUBLIC_CONTACT_EMAIL`). Set `EMAIL_REPLY_TO=""` to turn it off.
- Preview: `npm run preview:alert-email` writes `.preview/alert-email.html`. Dry run against a database: `DATABASE_URL=... npm run send-alerts -- --dry`.

## Owner notices

Set `ADMIN_NOTIFY_EMAIL` (Vercel env var, not in code: the repo is public) to get a short email on every new account (email, name, Google or email link, total accounts) and every new alert (who, name, criteria, frequency; alerts saved before sign-in come as one email at first sign-in). Repeat sign-ins don't send anything. Sent after the response (`after()`), so a failure never affects the person. At most `ADMIN_NOTIFY_PER_DAY` (10) a day and `ADMIN_NOTIFY_PER_MONTH` (150) per 30 days; past that, notices are only counted (`admin_notices` table) and the next email that goes out says how many were skipped. Code: `lib/admin-notice.ts`, `lib/server/admin-notify.ts`.

## Usage analytics

PostHog, on only when `NEXT_PUBLIC_POSTHOG_KEY` is set (plus `NEXT_PUBLIC_POSTHOG_HOST`, default US cloud). Cookieless
(`persistence: "memory"`), no session recordings, no surveys, nobody identified. The browser sends to `/ingest` on our own
domain and `next.config.ts` forwards it, so ad blockers don't drop events.

Events: `$pageview`, `apply`, `search` (`q` = filters summary, `raw_query` = typed text, `results`, `zero_results`), `save`, `hide`, `report` from the browser
(`lib/track.ts`); `signup` and `alert` from the server (`lib/server/events.ts`). Alert email links carry
`utm_source=alert_email` and `utm_content=job|search`, so clicks show up as page views with that source.

## Tests

```bash
npm test                                   # classifier + normalizer (no database)
DATABASE_URL=postgres://... npm run test:db # collector + search against a scratch Postgres (drops its tables!)
```

## Screens

- `/` Home: what the product is, big search bar, popular searches, latest jobs, "no account needed" call to action.
- `/login` Sign up / log in: "Continue with Google" and email magic link. **Mocked**: nothing is sent; the user is stored in localStorage. Swap in a real provider (e.g. Auth.js or Supabase Auth) in `lib/store.tsx` (`signIn` / `signOut`).
- `/search` Search: pill search bar (free text like "senior go backend remote 150k" is turned into filters), quick chips, "More filters" sheet (role, skills include/exclude, company stage, posted within), job cards, job detail side sheet with Apply, Save, Hide company.
- `/resume` Resume and match (**hidden for now**: turn on with `FEATURES.resumeMatch` in `lib/features.ts`): upload a PDF, Word (.docx) or text resume, or paste it. It is parsed **in the browser** (never uploaded); only the extracted skills and preferences are kept in localStorage. The user can edit skills, years, level, preferred setting and minimum pay. Every job then shows a match % (card badge, detail breakdown), with a "Best match" sort and a "70%+ match" filter.
- `/tracker` Application board: Saved, Applied, Interviewing, Offer, Ghosted. Applied jobs with no reply for 21 days get a nudge.
- `/alerts` Saved searches with frequency, plus hidden companies.
- `/status` Collector health: recent runs, failing boards, sudden drops.

## Layout

```
app/            routes (/, /search, /tracker, /alerts, /status, /api/jobs, /api/stats, /api/cron/collect) and globals.css
components/     UI pieces (SearchView, JobCard, JobDetail, FiltersPanel, Sheet, TrackerBoard, AlertsList)
lib/types.ts    data shapes
lib/server/     collector, ATS clients, normalizer, classifier, schema, jobs queries (server only)
lib/jobs-client.ts  browser hooks for /api/jobs
lib/sample-data.ts  sample jobs, served when DATABASE_URL is not set
lib/filters.ts  free-text query parsing and the in-memory filter used for sample data
lib/store.tsx   client state + localStorage
lib/resume.ts   resume text extraction (unpdf for PDF, fflate for DOCX) and profile guessing
lib/skills.ts   skill dictionary and aliases used to read resumes
lib/match.ts    match scoring behind a `Matcher` interface
```

## AI matching (behind a flag, off by default)

For signed-in people: a 5-step setup at `/profile` (resume, check what the AI found, must-haves incl. home state,
skills to skip, daily email),
a match % on every job, `/for-you` with their best matches across every open job, "Why do I fit?" on job pages,
and a daily top-10 email.

How it stays cheap: the AI (Claude Haiku 5.5) reads each **job** once and each **resume** once. The match % itself is
plain rules in `lib/ai-match.ts` (must-have skills 40, role 20, experience 15, where 10, pay 10, nice-to-have 5), so it
costs nothing per person. "Why do I fit?" is the only per-person AI call; it is cached per person and job.
The resume text is read once by the AI. With resume tailoring on, the file itself is also kept (see below).

To turn it on:

1. Vercel: add `ANTHROPIC_API_KEY` and `NEXT_PUBLIC_AI_MATCH=1`, then redeploy.
2. GitHub, Settings → Secrets and variables → Actions: secret `ANTHROPIC_API_KEY`, variable `AI_READ_JOBS` = `1`.
   After each collection, the "AI reads new jobs" step reads up to `AI_READ_PER_RUN` (default 1,500) new or changed jobs.
   The first ~20,000 jobs take about a day of runs; until a job is read it keeps its keyword-matched skills.

3. Optional, meaning-based order (recommended): a Voyage AI key (voyageai.com; add a payment method, or the free tier
   is limited to 3 requests a minute; the first 200M tokens stay free). Add `VOYAGE_API_KEY` in Vercel and as a GitHub
   Actions secret. The "Embed new jobs" step then embeds new jobs after each collection (voyage-4-lite, 512 numbers per
   job in Postgres via pgvector, `job_embed`), and each profile on save (`user_embed`). For You then picks the 2,000
   jobs closest to the person's taste across every live job, and closeness adds up to 15 points
   in the order. The match % shown stays the rules score. Without the key everything still works on rules alone.

"More like this" / "Not for me" on For You (`user_job_feedback`): not-for-me jobs never come back; reasons can add skills
to skip, raise the minimum pay or hide the company; likes and dislikes steer the taste when embeddings are on.

### AI job read: tech check, summary and filter facts

The same one call per job (prompt: `JOB_PROMPT` in `lib/server/ai.ts`) also returns the job type, a 3-line summary,
the real level, visa, clearance, remote states, pay found in the text, and resume keywords (table `job_ai`; `keywords` = posting words beyond the skills, for resume tailoring). Every open job read with
the older prompt is read once more (`AI_READ_VERSION` in `lib/server/ai-jobs.ts`).

- **Drop jobs that aren't tech:** GitHub variable `AI_TECH_CHECK` = `1`. Two steps, to keep AI calls down:
  1. Titles of new jobs are sorted ~100 per call (tech / not tech / unsure). Clear non-tech titles skip the full read.
  2. Tech and unsure jobs get the full read. Jobs whose type isn't in `AI_TECH_KEEP` (default
     `software,qa_test,data_analytics`) are **deleted** from `jobs`, and a small `skipped_jobs` record (company, ATS id,
     content hash, type, title) stops the collector adding them back while the posting is unchanged.
  Other types: `design`, `product`, `it_support`, `business_analyst`, `sales_customer`, `hardware`, `other`. Add one to
  `AI_TECH_KEEP`, or set `AI_TECH_CHECK` to `0`, and the next collection adds those jobs back as new (and the AI reads
  them again). A skip record goes away when the posting leaves the feed. To see what was dropped:
  `select role_type, count(*) from skipped_jobs group by 1;`
- **Read every existing job at once:** Actions → "AI read all jobs" → Run workflow. One long run (up to ~3 hours)
  reads every open job not read yet, instead of 1,500 per collection. It lifts that day's call limit to the number
  of jobs plus 4,000. Afterwards, each collection only reads jobs it just found (`AI_READ_NEW_HOURS`); older unread jobs are never read unless you run this.
- **Summary and facts are ON by default** (`NEXT_PUBLIC_AI_JOB_FACTS=0` in Vercel turns them off). Job pages get "In short"
  at the top; filters and cards use the AI's visa, clearance and pay where the rules found none, and its level.

Limits (env): `AI_DAILY_CALLS` (job reads per day, default 4,000), `AI_PEOPLE_DAILY_CALLS` (resume reads, fit notes and
tailoring together per day, default 2,000; job-reading batches never use it up), `AI_RESUME_READS_PER_DAY` (per person, 5),
`AI_FIT_NOTES_PER_DAY` (per person, 30), `MATCH_EMAIL_MIN_SCORE` (50). Daily emails share the alert email limits.
Cost so far: `select * from ai_usage order by day desc;` (tokens per day; Haiku 5.5 is $0.10 / $0.50 per million in / out).

## Company About tab (behind a flag, off by default)

Company pages can show two tabs, **Jobs** (today's page) and **About**: what the company does,
facts (founded, headquarters, size, public or private), perks from their job posts, the tech
their jobs ask for, "What's happening" (hiring from our data plus recent news headlines) and
similar companies. A company with no profile keeps today's page, with no tabs.

- The page only reads one saved row (`company_profiles`); it never calls an outside service.
- The **Read company profiles** workflow (by hand only since Dec 23, 2026: Actions -> Run) reads
  only companies that are due: no profile yet, profile older than 90 days, or news older than a
  week (3 days for companies with 100+ jobs). Up to 300 of each per run. A profile comes from the
  company's home page, 3 of its job posts (one Haiku call) and Wikidata facts; news comes from the
  GDELT news index, and Haiku drops headlines about a different company with the same name.
  Same headlines as last time = no AI call. About $2-3 a month.
- Needs the `DATABASE_URL` and `ANTHROPIC_API_KEY` secrets. Daily AI cap: repository variable
  `AI_COMPANY_DAILY_CALLS` (default 1,500), separate from job reads.
- Turn the tabs on: `NEXT_PUBLIC_COMPANY_ABOUT=1` in Vercel (Preview first), then redeploy.

## Resume tailoring (on by default)

"Tailor my resume" on job pages (signed-in people): a big modal with three steps (your resume, tailoring, review and
download). The AI (Haiku 5.5) rewrites the resume to the job: summary, skills lines, bullets reworded, up to 4 new
bullets, most relevant bullet moved up, and a short cover note. It never changes names, companies, titles, dates or
schools, and keeps existing numbers. Every change is highlighted, can be edited or undone, and highlights never end up
in the file. 5 a day per person (`AI_TAILORS_PER_DAY`).

Output: **your layout** (default) or a **clean template**.
- Word upload, your layout: the original .docx is edited in place (fonts, spacing, colors stay exactly the same).
- PDF upload, your layout: rebuilt as a close match (fonts, sizes, colors, order) with standard PDF fonts; not pixel exact.
- Clean template: one column, Word or PDF.

Storage: one current resume per person (`user_resumes`; tailored results in `user_tailored`). The file goes to a
private Cloudflare R2 bucket when the R2 env vars are set, otherwise into Postgres. Re-uploading replaces the old file
(deleted from R2) and re-reads the profile. "Delete my resume" on `/profile` removes it; deleting the profile does too.
Files up to 3 MB are kept (Vercel's 4.5 MB request limit).

It is on by default and needs only `ANTHROPIC_API_KEY` in Vercel (without it, people see "isn't switched on" when they
tailor). Off switch: `NEXT_PUBLIC_RESUME_TAILOR=0` in Vercel, then redeploy.

Optional, to keep resume files in R2 instead of Postgres (Vercel env vars, then redeploy):
1. Cloudflare dashboard → R2 → Create bucket (e.g. `tjb-resumes`, keep it private, no public access).
2. R2 → Manage API tokens → Create API token: "Object Read & Write", only that bucket. Copy the Access Key ID and Secret.
3. Vercel: `R2_ACCOUNT_ID` (Cloudflare account id), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

## Next steps

- Workday as a new file in `lib/server/ats/` (POST API, 20 per page, per-company site paths).
- Lever blocks Common Crawl's crawler (robots.txt), so new Lever boards only come from open-jobs-data or a CSV import.
- Move search to Meilisearch or Typesense past ~100k jobs.
- Accounts so saved jobs and alerts follow the user across devices.
- Deploy to Vercel: `npx vercel`.
