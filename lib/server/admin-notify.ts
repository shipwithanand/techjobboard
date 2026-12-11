import { after } from "next/server";
import { adminNoticeEmail, type AdminNotice } from "../admin-notice";
import { emptyFilters, describeFilters } from "../filters";
import type { Filters } from "../types";
import { readyDb } from "./db";
import { canSendEmail, sendEmail } from "./email";

// Emails the site owner when someone signs up or creates an alert. Off unless
// ADMIN_NOTIFY_EMAIL is set. Runs after the response is sent (never slows or breaks the
// user's action) and is capped so it can't eat the email quota that sign-in links and
// alert emails need: Resend's free plan allows 100 a day and 3,000 a month in total.
// Over the cap, notices are counted instead and the next email that goes out says how many.

const PER_DAY = () => Number(process.env.ADMIN_NOTIFY_PER_DAY ?? 10);
const PER_MONTH = () => Number(process.env.ADMIN_NOTIFY_PER_MONTH ?? 150);

const SCHEMA = /* sql */ `
create table if not exists admin_notices (
  id       bigserial primary key,
  kind     text not null,                 -- signup | alert
  at       timestamptz not null default now(),
  emailed  boolean not null,
  reported boolean not null default false -- a skipped notice that a later email has mentioned
);
create index if not exists admin_notices_at on admin_notices (at);
`;
let ready: Promise<unknown> | null = null;

const site = () => (process.env.SITE_URL ?? "https://techjobboard.dev").replace(/\/$/, "");

/** Readable criteria for a stored alert's filters (older rows may lack some fields). */
export function alertCriteria(filters: unknown): string {
  try {
    return describeFilters({ ...emptyFilters(), ...(filters as Partial<Filters>) });
  } catch {
    return "(couldn't read filters)";
  }
}

async function send(n: AdminNotice) {
  const to = process.env.ADMIN_NOTIFY_EMAIL?.trim();
  if (!to || !canSendEmail()) return;
  const sql = await readyDb();
  ready ??= sql.unsafe(SCHEMA).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;

  const [{ day, month }] = await sql<{ day: number; month: number }[]>`
    select count(*) filter (where emailed and at > now() - interval '24 hours')::int as day,
           count(*) filter (where emailed and at > now() - interval '30 days')::int as month
    from admin_notices`;
  if (day >= PER_DAY() || month >= PER_MONTH()) {
    await sql`insert into admin_notices (kind, emailed) values (${n.kind}, false)`;
    return;
  }
  // Claim the slot first so two sign-ups at once can't both slip past the cap.
  const [{ id }] = await sql<{ id: string }[]>`insert into admin_notices (kind, emailed) values (${n.kind}, true) returning id`;
  const missed = await sql<{ id: string; kind: string }[]>`
    update admin_notices set reported = true where not emailed and not reported
    returning id, kind`;
  const count = (k: string) => missed.filter((m) => m.kind === k).length;
  try {
    await sendEmail({ to, ...adminNoticeEmail(n, new Date(), site(), { signup: count("signup"), alert: count("alert") }) });
  } catch (e) {
    await sql`update admin_notices set emailed = false where id = ${id}`;
    if (missed.length) await sql`update admin_notices set reported = false where id in ${sql(missed.map((m) => m.id))}`;
    throw e;
  }
}

/** Queue an owner notice to run after the response. Never throws. */
export function notifyAdmin(build: () => Promise<AdminNotice | null> | AdminNotice | null) {
  if (!process.env.ADMIN_NOTIFY_EMAIL) return;
  const run = async () => {
    try {
      const n = await build();
      if (n) await send(n);
    } catch (e) {
      console.error("admin notice failed", e);
    }
  };
  try {
    after(run);
  } catch {
    // Outside a request (scripts, tests): just run it without waiting.
    void run();
  }
}

/** Notice for a new account. */
export function notifySignup(user: { email: string; name?: string }, method: string) {
  notifyAdmin(async () => {
    const sql = await readyDb();
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from "auth_user"`;
    return { kind: "signup", email: user.email, name: user.name, method, userNumber: n };
  });
}

/** Notice for alerts a person just created (one email even when several arrive at once). */
export function notifyAlerts(userId: string, alerts: { name: string; filters: unknown; frequency: string }[], fromFirstSignIn = false) {
  if (!alerts.length) return;
  notifyAdmin(async () => {
    const sql = await readyDb();
    const [u] = await sql<{ email: string }[]>`select email from "auth_user" where id = ${userId}`;
    if (!u) return null;
    return {
      kind: "alert",
      email: u.email,
      fromFirstSignIn,
      alerts: alerts.map((a) => ({ name: a.name, criteria: alertCriteria(a.filters), frequency: a.frequency })),
    };
  });
}
