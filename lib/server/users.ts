import { readyDb } from "./db";
import { logEvent } from "./events";
import { notifyAlerts } from "./admin-notify";
import type { Alert, AlertFrequency, SavedJob, TrackerStage } from "../types";
import { TRACKER_STAGES } from "../types";

// Accounts (Better Auth's tables, prefixed auth_) and what each person keeps:
// saved/tracked jobs, hidden companies and alerts. Idempotent, runs once per server instance.
export const USERS_SCHEMA_SQL = /* sql */ `
create table if not exists "auth_user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);
create table if not exists "auth_session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "auth_user" ("id") on delete cascade);
create table if not exists "auth_account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "auth_user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);
create table if not exists "auth_verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);
create table if not exists "auth_rate_limit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
create index if not exists "auth_session_userId_idx" on "auth_session" ("userId");
create index if not exists "auth_account_userId_idx" on "auth_account" ("userId");
create index if not exists "auth_verification_identifier_idx" on "auth_verification" ("identifier");

create table if not exists user_saved_jobs (
  user_id  text not null references "auth_user" ("id") on delete cascade,
  job_id   bigint not null,                -- no foreign key: closed jobs are deleted after 14 days
  stage    text not null,
  since    timestamptz not null default now(),
  primary key (user_id, job_id)
);
create table if not exists user_hidden_companies (
  user_id  text not null references "auth_user" ("id") on delete cascade,
  company  text not null,                  -- companies.slug
  primary key (user_id, company)
);
create table if not exists user_alerts (
  id           text primary key,
  user_id      text not null references "auth_user" ("id") on delete cascade,
  name         text not null,
  filters      jsonb not null,
  frequency    text not null,              -- Instant | Daily digest | Weekly | Off
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz                 -- end of the window the last alert email covered
);
create index if not exists user_alerts_user on user_alerts (user_id);
-- Alerts made with only an email (no sign-in) wait here until the confirm link is tapped.
alter table user_alerts add column if not exists confirmed boolean not null default true;
alter table user_alerts add column if not exists ip_hash text;      -- rate limit for email-only alerts
create index if not exists user_alerts_ip on user_alerts (ip_hash, created_at) where ip_hash is not null;
-- One row per alert email sent; also how we stay inside the email provider's daily limit.
create table if not exists alert_emails (
  id          bigserial primary key,
  user_id     text not null references "auth_user" ("id") on delete cascade,
  sent_at     timestamptz not null default now(),
  frequency   text not null,
  alerts      int not null,
  jobs        int not null,
  provider_id text
);
create index if not exists alert_emails_sent on alert_emails (sent_at);

-- AI matching (FEATURES.aiMatch): what each person told us in onboarding. The resume file is
-- never stored, only what the AI read from it (skills, years, level, roles, a short summary).
create table if not exists user_profiles (
  user_id          text primary key references "auth_user" ("id") on delete cascade,
  resume_name      text not null default '',
  roles            text[] not null default '{}',
  level            text not null,
  years            int not null default 0,
  skills           text[] not null default '{}',
  setting          text not null default '',
  min_pay          int not null default 0,
  needs_visa       boolean not null default false,
  no_clearance     boolean not null default false,
  no_contract      boolean not null default false,
  daily_email      boolean not null default true,
  summary          text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_match_email_at timestamptz,            -- end of the window the last daily top-10 email covered
  avoid_skills     text[] not null default '{}',  -- stacks they'd rather skip: jobs that require one are left out
  home_state       text not null default '',      -- two-letter US state, '' = not said
  relocate         boolean not null default false,
  titles           text[] not null default '{}'   -- job titles they want, typed freely ("Java Developer")
);
-- Columns added after the first preview made the table. Checked first so nothing takes a lock
-- when they're already there (an ALTER on every cold start once froze the site).
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'user_profiles' and column_name = 'relocate') then
    alter table user_profiles add column if not exists avoid_skills text[] not null default '{}',
      add column if not exists home_state text not null default '',
      add column if not exists relocate boolean not null default false;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'user_profiles' and column_name = 'titles') then
    alter table user_profiles add column if not exists titles text[] not null default '{}';
  end if;
end $$;
-- "More like this" / "Not for me" on matches. Not-for-me jobs never show in their matches again;
-- both steer which jobs come first (with embeddings on). reason: level | stack | location | pay | company | other.
create table if not exists user_job_feedback (
  user_id    text not null references "auth_user" ("id") on delete cascade,
  job_id     bigint not null,
  verdict    text not null check (verdict in ('like', 'dislike')),
  reason     text,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
create index if not exists user_job_feedback_recent on user_job_feedback (user_id, created_at desc);
-- "Why do I fit?" answers, kept so the same question never costs twice. Cleared when the profile changes.
create table if not exists user_fit_notes (
  user_id    text not null references "auth_user" ("id") on delete cascade,
  job_id     bigint not null,
  fit        text[] not null default '{}',
  gaps       text[] not null default '{}',
  tip        text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
-- AI reads per person per day (resume uploads and "Why do I fit?"), for per-person limits.
create table if not exists user_ai_calls (
  user_id  text not null references "auth_user" ("id") on delete cascade,
  day      date not null default current_date,
  kind     text not null,
  calls    int not null default 0,
  primary key (user_id, day, kind)
);
`;

let ready: Promise<void> | null = null;

export async function ensureUserTables() {
  ready ??= readyDb()
    .then((sql) => sql.unsafe(USERS_SCHEMA_SQL))
    .then(() => undefined)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

export interface UserData {
  saved: Record<number, SavedJob>;
  hidden: string[];
  alerts: Alert[];
}

const FREQS: AlertFrequency[] = ["Instant", "Daily digest", "Weekly", "Off"];
const MAX_SAVED = 2000;
const MAX_HIDDEN = 500;
const MAX_ALERTS = 25;

const isStage = (s: unknown): s is TrackerStage => typeof s === "string" && (TRACKER_STAGES as readonly string[]).includes(s);
const isFreq = (s: unknown): s is AlertFrequency => typeof s === "string" && (FREQS as string[]).includes(s);
const str = (s: unknown, max: number) => (typeof s === "string" && s.length > 0 && s.length <= max ? s : null);
const jobId = (n: unknown) => (typeof n === "number" ? n : typeof n === "string" ? Number(n) : NaN);
const validId = (n: number) => Number.isSafeInteger(n) && n > 0;
const sinceDate = (ms: unknown) => {
  const n = typeof ms === "number" ? ms : NaN;
  return Number.isFinite(n) && n > 0 && n < Date.now() + 86_400_000 ? new Date(n) : new Date();
};
const cleanFilters = (f: unknown) => (f && typeof f === "object" && !Array.isArray(f) && JSON.stringify(f).length < 4000 ? (f as Record<string, unknown>) : null);

export async function getUserData(userId: string): Promise<UserData> {
  await ensureUserTables();
  const sql = await readyDb();
  const [saved, hidden, alerts] = await Promise.all([
    sql<{ job_id: string; stage: TrackerStage; since: Date }[]>`select job_id, stage, since from user_saved_jobs where user_id = ${userId}`,
    sql<{ company: string }[]>`select company from user_hidden_companies where user_id = ${userId} order by company`,
    sql<{ id: string; name: string; filters: Alert["filters"]; frequency: AlertFrequency }[]>`
      select id, name, filters, frequency from user_alerts where user_id = ${userId} and confirmed order by created_at`,
  ]);
  return {
    saved: Object.fromEntries(saved.map((r) => [Number(r.job_id), { stage: r.stage, since: r.since.getTime() }])),
    hidden: hidden.map((r) => r.company),
    alerts: alerts.map((a) => ({ id: a.id, name: a.name, filters: a.filters, frequency: a.frequency })),
  };
}

/**
 * Copy what this browser kept while signed out into the account. What the account
 * already has wins; nothing is deleted.
 */
export async function mergeUserData(userId: string, input: Partial<Record<keyof UserData, unknown>>) {
  await ensureUserTables();
  const sql = await readyDb();
  const saved = input.saved && typeof input.saved === "object" ? Object.entries(input.saved as Record<string, unknown>).slice(0, MAX_SAVED) : [];
  const hidden = Array.isArray(input.hidden) ? input.hidden.slice(0, MAX_HIDDEN) : [];
  const alerts = Array.isArray(input.alerts) ? input.alerts.slice(0, MAX_ALERTS) : [];

  const added: { name: string; filters: unknown; frequency: string }[] = [];
  await sql.begin(async (tx) => {
    for (const [id, v] of saved) {
      const n = jobId(id);
      const s = v as Partial<SavedJob> | null;
      if (!validId(n) || !s || !isStage(s.stage)) continue;
      await tx`insert into user_saved_jobs (user_id, job_id, stage, since) values (${userId}, ${n}, ${s.stage}, ${sinceDate(s.since)})
               on conflict do nothing`;
    }
    for (const c of hidden) {
      const slug = str(c, 200);
      if (slug) await tx`insert into user_hidden_companies (user_id, company) values (${userId}, ${slug}) on conflict do nothing`;
    }
    const [{ n: have }] = await tx<{ n: number }[]>`select count(*)::int as n from user_alerts where user_id = ${userId}`;
    let room = MAX_ALERTS - have;
    for (const a of alerts as Partial<Alert>[]) {
      if (room <= 0) break;
      const id = str(a?.id, 100);
      const name = str(a?.name, 300);
      const filters = cleanFilters(a?.filters);
      if (!id || !name || !filters) continue;
      // The same search saved twice (e.g. on two devices) becomes one alert.
      const frequency = isFreq(a.frequency) ? a.frequency : "Daily digest";
      const r = await tx`insert into user_alerts (id, user_id, name, filters, frequency)
        select ${id}, ${userId}, ${name}, ${sql.json(filters as never)}, ${frequency}
        where not exists (select 1 from user_alerts where user_id = ${userId} and (id = ${id} or (name = ${name} and filters = ${sql.json(filters as never)})))
        on conflict (id) do nothing`;
      room -= r.count;
      if (r.count > 0) added.push({ name, filters, frequency });
    }
  });
  // Alerts saved while signed out (or before signing in) count as created now.
  await Promise.all(added.map(() => logEvent("alert", { from: "first_sign_in" })));
  notifyAlerts(userId, added, true);
  return getUserData(userId);
}

export type UserOp =
  | { op: "save"; jobId: number; stage: TrackerStage | null; since?: number }
  | { op: "hide"; company: string; hidden: boolean }
  | { op: "alert.add"; alert: Alert }
  | { op: "alert.update"; id: string; frequency: AlertFrequency }
  | { op: "alert.delete"; id: string };

/** Apply one change. Returns false when the input is invalid. */
export async function applyUserOp(userId: string, o: UserOp): Promise<boolean> {
  await ensureUserTables();
  const sql = await readyDb();
  switch (o?.op) {
    case "save": {
      const n = jobId(o.jobId);
      if (!validId(n)) return false;
      if (o.stage === null) {
        await sql`delete from user_saved_jobs where user_id = ${userId} and job_id = ${n}`;
        return true;
      }
      if (!isStage(o.stage)) return false;
      const [{ c }] = await sql<{ c: number }[]>`select count(*)::int as c from user_saved_jobs where user_id = ${userId}`;
      if (c >= MAX_SAVED) return false;
      await sql`insert into user_saved_jobs (user_id, job_id, stage, since) values (${userId}, ${n}, ${o.stage}, ${sinceDate(o.since)})
                on conflict (user_id, job_id) do update set stage = excluded.stage, since = excluded.since`;
      return true;
    }
    case "hide": {
      const slug = str(o.company, 200);
      if (!slug) return false;
      if (o.hidden) await sql`insert into user_hidden_companies (user_id, company) values (${userId}, ${slug}) on conflict do nothing`;
      else await sql`delete from user_hidden_companies where user_id = ${userId} and company = ${slug}`;
      return true;
    }
    case "alert.add": {
      const a = o.alert;
      const id = str(a?.id, 100);
      const name = str(a?.name, 300);
      const filters = cleanFilters(a?.filters);
      if (!id || !name || !filters) return false;
      const frequency = isFreq(a.frequency) ? a.frequency : "Daily digest";
      const r = await sql`insert into user_alerts (id, user_id, name, filters, frequency)
        select ${id}, ${userId}, ${name}, ${sql.json(filters as never)}, ${frequency}
        where (select count(*) from user_alerts where user_id = ${userId}) < ${MAX_ALERTS}
        on conflict (id) do nothing`;
      if (r.count > 0) {
        notifyAlerts(userId, [{ name, filters, frequency }]);
        await logEvent("alert");
      }
      return r.count > 0;
    }
    case "alert.update": {
      if (!isFreq(o.frequency) || !str(o.id, 100)) return false;
      await sql`update user_alerts set frequency = ${o.frequency} where id = ${o.id} and user_id = ${userId}`;
      return true;
    }
    case "alert.delete": {
      if (!str(o.id, 100)) return false;
      await sql`delete from user_alerts where id = ${o.id} and user_id = ${userId}`;
      return true;
    }
    default:
      return false;
  }
}
