# TechJobBoard

Free tech job search. Every job comes straight from the employer's hiring system (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Workday) and is checked live.

This is the web UI, built from the approved "Friendly" prototype. It runs on **sample data** for now; saved jobs, the tracker and alerts are kept in the browser (localStorage).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Screens

- `/` Home: what the product is, big search bar, popular searches, latest jobs, "no account needed" call to action.
- `/login` Sign up / log in: "Continue with Google" and email magic link. **Mocked**: nothing is sent; the user is stored in localStorage. Swap in a real provider (e.g. Auth.js or Supabase Auth) in `lib/store.tsx` (`signIn` / `signOut`).
- `/search` Search: pill search bar (free text like "senior go backend remote 150k" is turned into filters), quick chips, "More filters" sheet (role, skills include/exclude, company stage, posted within), job cards, job detail side sheet with Apply, Save, Hide company.
- `/resume` Resume and match (**hidden for now**: turn on with `FEATURES.resumeMatch` in `lib/features.ts`): upload a PDF, Word (.docx) or text resume, or paste it. It is parsed **in the browser** (never uploaded); only the extracted skills and preferences are kept in localStorage. The user can edit skills, years, level, preferred setting and minimum pay. Every job then shows a match % (card badge, detail breakdown), with a "Best match" sort and a "70%+ match" filter.
- `/tracker` Application board: Saved, Applied, Interviewing, Offer, Ghosted. Applied jobs with no reply for 21 days get a nudge.
- `/alerts` Saved searches with frequency, plus hidden companies.

## Layout

```
app/            routes (layout, /, /tracker, /alerts) and globals.css
components/     UI pieces (SearchView, JobCard, JobDetail, FiltersPanel, Sheet, TrackerBoard, AlertsList)
lib/types.ts    data shapes
lib/data.ts     sample companies and jobs (swap for the jobs API later)
lib/filters.ts  filter matching and free-text query parsing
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

- Replace `lib/data.ts` with a fetch from the jobs API (Postgres fed by the Python collectors).
- Accounts so saved jobs and alerts follow the user across devices.
- Deploy to Vercel: `npx vercel`.
