# TechJobBoard

Free tech job search. Every job comes straight from the employer's hiring system (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday) and is checked live.

Next.js app (UI + jobs API + job collector) for Vercel, with Postgres (Neon). Without a database it runs on **sample data**. Saved jobs, the tracker and alerts are kept in the browser (localStorage).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no `DATABASE_URL` the site shows sample data.

To run against a real database locally, copy `.env.example` to `.env.local`, set `DATABASE_URL`, then `npm run collect` (all companies) or `npm run collect -- stripe,figma`.

## How jobs get in

```
GitHub Actions (every 2 h) ─┐
Vercel Cron (daily backup) ─┴─> GET /api/cron/collect  (Bearer CRON_SECRET)
                                   │  lease in Postgres: never two runs at once
                                   │  picks companies not checked in 90 min, 6 at a time, ~270 s budget
                                   ▼
              Greenhouse / Lever / Ashby public board APIs  (lib/server/ats/*)
                                   ▼
   normalize (lib/server/normalize.ts, classify.ts, text.ts)
     title, family, level, years, Remote/Hybrid/Onsite, location, USD pay, must/nice skills,
     on-call, responsibilities, requirements, apply URL, posted date, raw JSON
     non-tech roles (sales, recruiting, PM, design, mechanical...) are dropped
                                   ▼
   Postgres (lib/server/schema.ts)
     upsert on (company, ATS job id); unchanged postings aren't rewritten (content hash)
     jobs missing from the feed are closed at once; they re-open if they come back
     reposts (same company + title + location) are marked duplicate_of and hidden
     an empty feed only closes jobs on the second empty result in a row
     boards that 404 three times are switched off; failing boards back off 1.5 h → 24 h
                                   ▼
   GET /api/jobs  (lib/server/jobs.ts): open, non-duplicate jobs only, Postgres full-text search + filters
   /status        run history, failing boards, sudden drops
```

"Verified X ago" on each job is the company's last successful check: every open job was seen live on the ATS then.

**Company registry**: `lib/server/companies.ts` (about 130 tech companies). It's upserted into the `companies` table on every cold start, so adding a line and deploying is enough. Board names come from the careers URL (see the comment in that file). Wrong ones are switched off automatically and show on `/status`.

**Tuning the classifier**: rules are regexes in `lib/server/classify.ts`; add a case to `tests/classify.test.ts` when you change one.

## Deploy on Vercel

1. **Database**: Vercel project → Storage (Marketplace) → Neon → create and connect it. That sets `DATABASE_URL`. Use the pooled connection string if you set it by hand. Tables are created automatically on the first collector run.
2. **CRON_SECRET**: Vercel project → Settings → Environment Variables → add `CRON_SECRET` (any long random string, e.g. `openssl rand -hex 32`) for Production. Redeploy.
3. **Every-2-hours schedule**: GitHub repo → Settings → Secrets and variables → Actions → add `SITE_URL` (e.g. `https://techjobboard.vercel.app`, no trailing slash) and `CRON_SECRET` (same value). The `Collect jobs` workflow then runs every 2 hours; run it once by hand from the Actions tab to fill the database. Vercel's Hobby plan only allows daily crons, so `vercel.json` has a daily run as a backup.
4. Check `/status` after the first run.

No Redis is needed: the run lease and the per-company schedule live in Postgres.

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

## Match scoring

`ruleMatcher` in `lib/match.ts` scores 0 to 100: must-have skills 50, nice-to-have skills 10, level 20, location 10, pay 10.
It implements the `Matcher` interface and returns a `MatchResult` (score plus per-part breakdown). To move to the planned
Python + pgvector matcher, have the API return the same `MatchResult` shape (e.g. `POST /api/match`), blending embedding
similarity into the score, and swap the matcher used in `lib/store.tsx`. The UI does not need to change.

## Next steps

- More ATSs (Workable, SmartRecruiters, Workday) as new files in `lib/server/ats/`.
- Grow the company list, e.g. from public lists of Greenhouse/Lever/Ashby boards.
- Move search to Meilisearch or Typesense past ~100k jobs; add pgvector when matching comes back.
- Accounts so saved jobs and alerts follow the user across devices.
- Deploy to Vercel: `npx vercel`.
