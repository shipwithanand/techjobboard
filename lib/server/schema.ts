// Database schema. Idempotent: runs on every cold start of the collector (see ensureSetup).
export const SCHEMA_SQL = /* sql */ `
-- TechJobBoard schema. Idempotent: safe to run on every deploy / cold start.

-- Company registry: who we collect from, and how their last checks went.
create table if not exists companies (
  id                   serial primary key,
  slug                 text not null unique,          -- our id, e.g. "stripe"
  name                 text not null,
  ats                  text not null check (ats in ('greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'workday', 'gem', 'rippling', 'recruitee', 'icims', 'eightfold', 'amazon', 'oracle', 'bamboohr', 'jobvite', 'careersite')),
  board                text not null,                 -- the ATS board token / site name
  stage                text check (stage in ('Startup', 'Growth', 'Public')),
  industry             text,
  size                 text,
  color                text,
  active               boolean not null default true, -- false = stop collecting (e.g. board gone)
  last_checked_at      timestamptz,                   -- last attempt
  last_ok_at           timestamptz,                   -- last successful fetch: every open job was seen live then
  consecutive_failures int not null default 0,
  last_error           text,
  open_jobs            int not null default 0,        -- open tech jobs after the last check
  feed_jobs            int not null default 0,        -- all postings in the feed (tech and non-tech)
  created_at           timestamptz not null default now(),
  unique (ats, board)
);

-- One row per posting on a company's board (tech roles only).
create table if not exists jobs (
  id               bigserial primary key,
  company_id       int not null references companies(id) on delete cascade,
  ats_job_id       text not null,                     -- the ATS's own id: first dedupe key
  title            text not null,
  family           text not null,
  level            text not null,
  yoe              text not null default '',
  setting          text not null,                     -- Remote | Hybrid | Onsite
  location         text not null,
  locations        text[] not null default '{}',
  department       text,
  pay_min          int,                               -- yearly, thousands of USD
  pay_max          int,
  skills_must      text[] not null default '{}',
  skills_nice      text[] not null default '{}',
  skills           text[] not null default '{}',      -- must + nice, for filtering
  on_call          boolean not null default false,
  responsibilities text[] not null default '{}',
  requirements     text[] not null default '{}',
  description      text not null default '',          -- plain text, capped, for search
  apply_url        text not null,
  posted_at        timestamptz not null,
  first_seen_at    timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  closed_at        timestamptz,                       -- set when the job disappears from the feed
  dedupe_key       text not null,                     -- company + normalized title + location
  duplicate_of     bigint,                            -- set on reposts of the same role
  content_hash     text not null,
  search           tsvector generated always as (
                     setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
                     setweight(to_tsvector('english', coalesce(department, '')), 'B') ||
                     setweight(to_tsvector('english', coalesce(description, '')), 'C')
                   ) stored,
  unique (company_id, ats_job_id)
);

-- The site only reads open, non-duplicate jobs: index just those.
create index if not exists jobs_live_posted on jobs (posted_at desc) where closed_at is null and duplicate_of is null;
create index if not exists jobs_live_pay on jobs (pay_max desc nulls last) where closed_at is null and duplicate_of is null;
create index if not exists jobs_company_open on jobs (company_id) where closed_at is null;
create index if not exists jobs_search on jobs using gin (search);
create index if not exists jobs_skills on jobs using gin (skills);

-- Run health: one row per collector run, one per company checked.
create table if not exists collect_runs (
  id                bigserial primary key,
  trigger           text not null,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  companies_ok      int not null default 0,
  companies_failed  int not null default 0,
  jobs_seen         int not null default 0,
  jobs_new          int not null default 0,
  jobs_updated      int not null default 0,
  jobs_closed       int not null default 0,
  remaining         int not null default 0,
  note              text
);

create table if not exists company_checks (
  id          bigserial primary key,
  run_id      bigint references collect_runs(id) on delete cascade,
  company_id  int not null references companies(id) on delete cascade,
  checked_at  timestamptz not null default now(),
  ok          boolean not null,
  http_status int,
  ms          int,
  feed_jobs   int,
  tech_jobs   int,
  new_jobs    int,
  closed_jobs int,
  error       text
);
create index if not exists company_checks_company on company_checks (company_id, checked_at desc);

-- A lease so two runs never collect at the same time (cron + manual, retries...).
create table if not exists locks (
  name       text primary key,
  holder     text not null,
  expires_at timestamptz not null
);

-- Added after launch.
alter table companies add column if not exists strict_titles boolean not null default false;

-- Dynamic company list (Dec 2026).
-- tier: hot (20+ open tech jobs) | warm (3-19) | cold (under 3); next_check_at says when the collector fetches it next.
alter table companies add column if not exists tier text;
alter table companies add column if not exists next_check_at timestamptz;
-- seed = lib/server/companies.ts, discovered = promoted from board_candidates.
alter table companies add column if not exists source text not null default 'seed';
-- The company's website, for its logo. From the seed list, or read from the job apply links.
alter table companies add column if not exists domain text;
-- When we last looked for a missing website (lib/server/company-sites.ts); retried after 30 days.
alter table companies add column if not exists domain_checked_at timestamptz;
create index if not exists companies_due on companies (next_check_at nulls first) where active;

-- The raw ATS posting doubled each row's size and nothing read it. Every open job is
-- fetched again on every run, so new fields can be read from the live feed instead.
alter table jobs drop column if exists raw;
alter table jobs add column if not exists visa_sponsorship text check (visa_sponsorship in ('yes', 'no')); -- null = posting doesn't say
alter table jobs add column if not exists employment_type text;                 -- full_time | part_time | contract | internship | temporary
alter table jobs add column if not exists clearance_required boolean not null default false;
alter table jobs add column if not exists posting_url text;                     -- the job's own page; apply_url goes straight to the form
-- More ATSs (Dec 2026): widen the ats check on existing databases.
alter table companies drop constraint if exists companies_ats_check;
alter table companies add constraint companies_ats_check check (ats in ('greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'workday', 'gem', 'rippling', 'recruitee', 'icims', 'eightfold', 'amazon', 'oracle', 'bamboohr', 'jobvite', 'careersite'));
create index if not exists jobs_closed on jobs (closed_at) where closed_at is not null;
-- Repost count for the trust line: other rows (closed or duplicate) with the same title + location.
create index if not exists jobs_company_dedupe on jobs (company_id, dedupe_key);
-- US states a job is in (two-letter codes, read from its locations) for "Near me".
-- null = not worked out yet; backfillStates() fills those on the next start.
-- (A first preview made a "states" column with '{}' everywhere; it is replaced by us_states.)
alter table jobs drop column if exists states;
alter table jobs add column if not exists us_states text[];
create index if not exists jobs_live_us_states on jobs using gin (us_states) where closed_at is null and duplicate_of is null;

-- Every job board we have heard of, from open data and (later) suggestions. The verifier
-- checks each one and promotes boards with enough open tech jobs into companies.
create table if not exists board_candidates (
  id             serial primary key,
  ats            text not null,
  board          text not null,
  name           text,                               -- company name when the source gives one
  source         text not null,                      -- common-crawl | open-jobs-data | lastround | manual ...
  status         text not null default 'new' check (status in ('new', 'live', 'few_jobs', 'dead', 'error', 'blocked')),
  feed_jobs      int,
  tech_jobs      int,
  attempts       int not null default 0,
  last_error     text,
  first_seen_at  timestamptz not null default now(),
  checked_at     timestamptz,
  next_check_at  timestamptz
);
create unique index if not exists board_candidates_key on board_candidates (ats, lower(board));
create index if not exists board_candidates_due on board_candidates (status, next_check_at);

-- Feedback and suggestions from the site's "Feedback" button. Read them in the Neon SQL editor:
--   select created_at, kind, message, email, page from feedback order by created_at desc limit 50;
create table if not exists feedback (
  id          bigserial primary key,
  kind        text not null check (kind in ('idea', 'problem', 'other')),
  message     text not null,
  email       text,                                   -- only if they want a reply
  user_id     text,                                   -- set when signed in
  page        text,                                   -- path + query they were on
  user_agent  text,
  ip_hash     text,                                   -- salted hash, only for rate limiting
  status      text not null default 'new' check (status in ('new', 'done')),
  created_at  timestamptz not null default now()
);
create index if not exists feedback_recent on feedback (created_at desc);
create index if not exists feedback_ip on feedback (ip_hash, created_at);

-- Open tech jobs per company per day, written after each collector run (last run of the
-- day wins). Company pages compare against it for "up 8 in the last 30 days".
create table if not exists company_daily (
  company_id  int not null references companies(id) on delete cascade,
  day         date not null,
  open_jobs   int not null,
  primary key (company_id, day)
);

-- AI matching (FEATURES.aiMatch). What the AI read from each job, once per version of the posting
-- (content_hash): a changed posting is read again. Deleted with the job.
create table if not exists job_ai (
  job_id        bigint primary key references jobs(id) on delete cascade,
  content_hash  text not null,
  skills_must   text[] not null default '{}',
  skills_nice   text[] not null default '{}',
  years_min     int,
  model         text not null,
  read_at       timestamptz not null default now()
);

-- Added Dec 14: the same read also says what kind of job it is (tech or not), a 3-line summary,
-- and filter facts the rules miss. version: rows from an older prompt are read again once.
alter table job_ai add column if not exists version int not null default 1;
alter table job_ai add column if not exists role_type text;
alter table job_ai add column if not exists role_reason text;
alter table job_ai add column if not exists summary text[] not null default '{}';
alter table job_ai add column if not exists visa text check (visa in ('yes', 'no'));
alter table job_ai add column if not exists clearance boolean;
alter table job_ai add column if not exists remote_states text[] not null default '{}';
alter table job_ai add column if not exists pay_min int;                  -- yearly, thousands of USD
alter table job_ai add column if not exists pay_max int;
alter table job_ai add column if not exists level text;
alter table job_ai add column if not exists keywords text[] not null default '{}'; -- resume words from the posting beyond the skills (resume tailoring)
-- Set when AI_TECH_CHECK=1 and the AI says the job isn't one of the kinds we list (AI_TECH_KEEP).
-- Hidden from search, home, company pages, sitemap and emails; its page still opens.
alter table jobs add column if not exists ai_not_tech boolean not null default false;

-- Jobs the AI said aren't tech, deleted from jobs (AI_TECH_CHECK=1) so we don't store them. This
-- small record stops the collector adding them back (and the AI paying to read them again) while
-- the posting is unchanged. Lifted when the posting changes, when its kind is added to
-- AI_TECH_KEEP, or when AI_TECH_CHECK is off; dropped once the posting leaves the feed.
create table if not exists skipped_jobs (
  company_id  int not null references companies(id) on delete cascade,
  ats_job_id  text not null,
  content_hash text not null,
  role_type   text not null,
  title       text not null,
  skipped_at  timestamptz not null default now(),
  primary key (company_id, ats_job_id)
);

-- AI calls and tokens per day, for the daily cap (AI_DAILY_CALLS) and to see what it costs:
--   select * from ai_usage order by day desc, kind;
create table if not exists ai_usage (
  day            date not null,
  kind           text not null,                       -- job | resume | explain
  calls          int not null default 0,
  input_tokens   bigint not null default 0,
  output_tokens  bigint not null default 0,
  primary key (day, kind)
);

-- Which job pages we've told search engines about (scripts/ping-search.ts, after each collector
-- run): IndexNow (Bing and others) and Google's Indexing API, once when open and once when closed.
create table if not exists search_pings (
  job_id              bigint primary key references jobs(id) on delete cascade,
  indexnow_open_at    timestamptz,
  indexnow_closed_at  timestamptz,
  google_open_at      timestamptz,
  google_closed_at    timestamptz
);
-- The company page's About tab (lib/company-profile.ts): written by the nightly "Read company
-- profiles" workflow, read once per page view. No row, or an empty about = the page shows no tabs.
create table if not exists company_profiles (
  company_id       int primary key references companies(id) on delete cascade,
  tagline          text,
  about            text,                              -- null = not enough to say; tried again after 90 days
  known_for        text[] not null default '{}',
  customers        text,
  category         text,
  founded          int,
  hq               text,
  size             text,                              -- band, e.g. "201-500"
  ownership        text,                              -- Public | Private | Nonprofit
  ticker           text,
  wikidata         text,                              -- Q-id
  perks            text[] not null default '{}',
  sources          text[] not null default '{}',
  read_at          timestamptz,
  failures         int not null default 0,
  last_error       text,
  retry_after      timestamptz,
  news             jsonb not null default '[]',       -- [{title, source, url, date, topic}] newest first
  news_themes      jsonb not null default '[]',       -- [{kind, line}]
  news_key         text,                              -- article URLs last read, to skip unchanged news
  news_checked_at  timestamptz
);
create index if not exists company_profiles_category on company_profiles (category) where about is not null;
`;
