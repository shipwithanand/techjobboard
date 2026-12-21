// Alert emails. Each run (after every job collection, 6 a day on weekdays; none on weekends) finds the alerts that
// are due, looks for jobs we first saw since each alert's last email, and sends each person ONE
// email holding all their due alerts. Nothing is sent when nothing is new.
//
// When an alert is due (times in US Eastern):
//   Instant       every run
//   Daily digest  first run after 7:00 AM, once a day (no runs Sat/Sun, so Monday's covers Fri-Mon)
//   Weekly        first run after 7:00 AM on Monday
//
// Resend's free plan allows 100 emails a day and 3,000 a month (sign-in emails count too), so
// runs stop at ALERT_EMAILS_PER_DAY (default 80) and ALERT_EMAILS_PER_MONTH (default 2700).
// Daily and weekly emails go before instant ones. Anyone over the limit keeps their place:
// their alerts aren't marked sent, so the next run picks up the same jobs.
import { createHmac, timingSafeEqual } from "node:crypto";
import { renderDigest, JOBS_PER_ALERT, type Digest, type DigestFrequency, type DigestSection } from "../alert-email";
import { describeFilters, emptyFilters } from "../filters";
import { emailLink } from "../events";
import { jobPath } from "../job-url";
import { searchHref } from "../search-url";
import type { AlertFrequency, Filters } from "../types";
import { readyDb } from "./db";
import { canSendEmail, EmailError, sendEmail } from "./email";
import { searchJobs } from "./jobs";
import { siteUrl } from "./site";
import { ensureUserTables } from "./users";

const H = 3_600_000;
const TZ = "America/New_York";
const SEND_HOUR = 7;
/** Longest stretch one email covers, so a long outage doesn't produce a giant catch-up email.
 *  Daily is 78 h because nothing runs on weekends: Monday's email covers everything since
 *  Friday's (72 h) plus slack for late runs. Instant needs no more: no jobs are found while
 *  nothing runs. */
export const DAILY_WINDOW_H = 78;
const MAX_WINDOW_H: Record<DigestFrequency, number> = { Instant: 26, "Daily digest": DAILY_WINDOW_H, Weekly: 8 * 24 };
const ORDER: Record<DigestFrequency, number> = { Weekly: 0, "Daily digest": 1, Instant: 2 };

/* ---------- unsubscribe / frequency links ---------- */

function tokenSecret() {
  const s = process.env.ALERT_TOKEN_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is not set");
  return s;
}

/** Signed token for one person's email links. Doesn't expire: old emails' unsubscribe links must keep working. */
export function emailToken(userId: string): string {
  return createHmac("sha256", tokenSecret()).update(`alert-email:${userId}`).digest("base64url").slice(0, 32);
}

export function checkEmailToken(userId: string, token: string): boolean {
  if (!userId || !token) return false;
  const a = Buffer.from(emailToken(userId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const SETTING_CHOICES = ["Instant", "Daily digest", "Weekly", "Off"] as const satisfies readonly AlertFrequency[];

export function emailSettingsUrl(userId: string, f: AlertFrequency) {
  const u = new URLSearchParams({ u: userId, t: emailToken(userId), f });
  return `${siteUrl()}/email/settings?${u}`;
}

/** Page listing every alert of this person, opened from any alert email. Works without signing in. */
export function manageUrl(userId: string) {
  return `${siteUrl()}/alerts/manage?${new URLSearchParams({ u: userId, t: emailToken(userId) })}`;
}

/** Target of the List-Unsubscribe header: mail apps POST here for one-click unsubscribe. */
export function oneClickUrl(userId: string) {
  const u = new URLSearchParams({ u: userId, t: emailToken(userId) });
  return `${siteUrl()}/api/email/unsubscribe?${u}`;
}

/** Sets every alert of this person to the given frequency. */
export async function setAllAlertFrequency(userId: string, f: AlertFrequency) {
  await ensureUserTables();
  const sql = await readyDb();
  // Turning emails back on starts from now, so they don't get a backlog.
  await sql`update user_alerts set frequency = ${f}, last_sent_at = case when frequency = 'Off' then now() else last_sent_at end where user_id = ${userId}`;
}

/* ---------- when alerts are due ---------- */

/** Wall-clock parts of `d` in US Eastern. */
function eastern(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { y: +parts.year, m: +parts.month, d: +parts.day, hour: +parts.hour, minute: +parts.minute, weekday: parts.weekday as string };
}

/** The instant it is `hour`:00 Eastern on the Eastern calendar day of `d`, `daysBack` days earlier. */
function easternAt(d: Date, hour: number, daysBack = 0): Date {
  const e = eastern(d);
  const guess = Date.UTC(e.y, e.m - 1, e.d - daysBack, hour);
  // Offset of Eastern from UTC at that moment (-4 or -5 hours).
  const g = eastern(new Date(guess));
  const offset = Date.UTC(g.y, g.m - 1, g.d, g.hour, g.minute) - guess;
  return new Date(guess - offset);
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The most recent scheduled send time at or before `now` for this frequency. */
export function lastSlot(freq: DigestFrequency, now: Date): Date {
  if (freq === "Instant") return now;
  const today = easternAt(now, SEND_HOUR);
  const daily = today <= now ? today : easternAt(now, SEND_HOUR, 1);
  if (freq === "Daily digest") return daily;
  const back = WEEKDAYS.indexOf(eastern(daily).weekday);
  return easternAt(daily, SEND_HOUR, back);
}

export function isDue(freq: DigestFrequency, lastSentAt: Date | null, createdAt: Date, now: Date): boolean {
  if (freq === "Instant") return true;
  const slot = lastSlot(freq, now);
  return (lastSentAt ?? createdAt) < slot;
}

/* ---------- the run ---------- */

interface AlertRow {
  id: string;
  user_id: string;
  email: string;
  name: string;
  filters: Partial<Filters>;
  frequency: DigestFrequency;
  created_at: Date;
  last_sent_at: Date | null;
}

export interface AlertRunSummary {
  dueUsers: number;
  sent: number;
  /** Due, but no new jobs: marked as checked, nothing sent. */
  empty: number;
  failed: number;
  /** Not sent because of the daily or monthly email limit, or time ran out. Picked up next run. */
  deferred: number;
  dryRun: boolean;
  limitLeft: number;
}

const dateLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric" }).format(d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Builds one person's email from their due alerts, or null when none has new jobs. */
async function buildDigest(userId: string, email: string, alerts: AlertRow[], hidden: string[], now: Date, test = false): Promise<Digest | null> {
  const site = siteUrl();
  const sections: DigestSection[] = [];
  for (const a of alerts) {
    const filters: Filters = { ...emptyFilters(), ...a.filters, minMatch: 0 };
    const after = new Date(Math.max((a.last_sent_at ?? a.created_at).getTime(), now.getTime() - MAX_WINDOW_H[a.frequency] * H));
    // A test email shows the newest jobs that match right now, not only ones that are new since the last email.
    const firstSeen = test ? undefined : { after, before: now };
    const r = await searchJobs({ filters, hidden, sort: "new", limit: JOBS_PER_ALERT, offset: 0, firstSeen });
    if (!r.total) continue;
    sections.push({
      alertName: a.name,
      summary: describeFilters(filters),
      total: r.total,
      searchUrl: emailLink(site, searchHref(filters), "search"),
      jobs: r.jobs.map((j) => ({
        url: emailLink(site, jobPath(j), "job"),
        title: j.title,
        company: j.company.name,
        color: j.company.color,
        logoUrl: j.company.domain ? `${site}/api/logo?d=${encodeURIComponent(j.company.domain)}` : undefined,
        location: j.location,
        setting: j.setting,
        pay: j.pay,
        postedHoursAgo: j.postedHoursAgo,
        visa: j.visa,
      })),
    });
  }
  if (!sections.length) return null;
  const frequency = alerts.map((a) => a.frequency).sort((x, y) => ORDER[y] - ORDER[x])[0];
  return {
    frequency,
    sections,
    siteUrl: site,
    manageUrl: manageUrl(userId),
    unsubscribeUrl: emailSettingsUrl(userId, "Off"),
    email,
    dateLabel: dateLabel(now),
  };
}

export async function runAlertEmails(opts: { budgetMs?: number; dryRun?: boolean; onlyEmail?: string; now?: Date } = {}): Promise<AlertRunSummary> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 240_000;
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? !canSendEmail();
  await ensureUserTables();
  const sql = await readyDb();

  const perDay = Number(process.env.ALERT_EMAILS_PER_DAY ?? 80);
  const perMonth = Number(process.env.ALERT_EMAILS_PER_MONTH ?? 2700);
  const [{ day, month }] = await sql<{ day: number; month: number }[]>`
    select count(*) filter (where sent_at > now() - interval '24 hours')::int as day,
           count(*) filter (where sent_at > now() - interval '30 days')::int as month
    from alert_emails`;
  let left = Math.max(0, Math.min(perDay - day, perMonth - month));

  const rows = await sql<AlertRow[]>`
    select a.id, a.user_id, u.email, a.name, a.filters, a.frequency, a.created_at, a.last_sent_at
    from user_alerts a join "auth_user" u on u.id = a.user_id
    where a.frequency in ('Instant', 'Daily digest', 'Weekly') and a.confirmed
      -- Account alerts need a verified email; email-only alerts (ip_hash set) start when submitted.
      and (u."emailVerified" or a.ip_hash is not null)
      ${opts.onlyEmail ? sql`and lower(u.email) = lower(${opts.onlyEmail})` : sql``}
    order by a.user_id, a.created_at`;

  const byUser = new Map<string, AlertRow[]>();
  for (const a of rows) {
    if (!isDue(a.frequency, a.last_sent_at, a.created_at, now)) continue;
    byUser.set(a.user_id, [...(byUser.get(a.user_id) ?? []), a]);
  }
  // Daily and weekly people first: instant ones get another chance on the next run.
  const users = [...byUser.values()].sort((x, y) => Math.min(...x.map((a) => ORDER[a.frequency])) - Math.min(...y.map((a) => ORDER[a.frequency])));

  const s: AlertRunSummary = { dueUsers: users.length, sent: 0, empty: 0, failed: 0, deferred: 0, dryRun, limitLeft: left };
  for (const alerts of users) {
    if (Date.now() - started > budget || left <= 0) {
      s.deferred++;
      continue;
    }
    const { user_id: userId, email } = alerts[0];
    const ids = alerts.map((a) => a.id);
    try {
      const hidden = (await sql<{ company: string }[]>`select company from user_hidden_companies where user_id = ${userId}`).map((r) => r.company);
      const digest = await buildDigest(userId, email, alerts, hidden, now);
      if (!digest) {
        if (!dryRun) await sql`update user_alerts set last_sent_at = ${now} where id = any(${ids}::text[])`;
        s.empty++;
        continue;
      }
      const msg = renderDigest(digest);
      const jobs = digest.sections.reduce((n, x) => n + x.total, 0);
      if (dryRun) {
        console.log(`[dry run] ${email}: ${msg.subject}`);
        s.sent++;
        continue;
      }
      const providerId = await sendEmail({
        to: email,
        from: process.env.ALERTS_FROM || process.env.EMAIL_FROM?.replace(/<login@/, "<alerts@"),
        ...msg,
        headers: {
          "List-Unsubscribe": `<${oneClickUrl(userId)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
      await sql.begin(async (tx) => {
        await tx`update user_alerts set last_sent_at = ${now} where id = any(${ids}::text[])`;
        await tx`insert into alert_emails (user_id, frequency, alerts, jobs, provider_id) values (${userId}, ${digest.frequency}, ${digest.sections.length}, ${jobs}, ${providerId})`;
      });
      s.sent++;
      left--;
      await sleep(600); // Resend allows a few requests a second.
    } catch (e) {
      s.failed++;
      console.error("alert email failed", userId, e instanceof Error ? e.message : e);
      // Out of quota at the provider: stop and leave the rest for the next run.
      if (e instanceof EmailError && e.status === 429) left = 0;
    }
  }
  s.limitLeft = left;
  return s;
}

/* ---------- test email ---------- */

/** Test emails one person may send per hour (they also count toward the daily email limit). */
export const TEST_EMAILS_PER_HOUR = Number(process.env.ALERT_TEST_EMAILS_PER_HOUR ?? 3);

export type TestAlertResult =
  | { ok: true; jobs: number; alerts: number }
  | { ok: false; status: number; error: string };

/**
 * Sends the person's alert email right now, as a test: the same combined email (all their alerts
 * in one, same template and links) the scheduled run sends, but filled with the newest jobs that
 * match each alert now instead of only jobs new since the last email. Alerts set to Off are left
 * out unless every alert is Off. Doesn't touch last_sent_at, so scheduled emails carry on as before.
 */
export async function sendTestAlert(userId: string, now = new Date()): Promise<TestAlertResult> {
  if (!canSendEmail()) return { ok: false, status: 503, error: "Email sending isn't set up yet." };
  await ensureUserTables();
  const sql = await readyDb();
  const rows = await sql<(Omit<AlertRow, "frequency"> & { frequency: AlertFrequency; verified: boolean; ip_hash: string | null })[]>`
    select a.id, a.user_id, u.email, a.name, a.filters, a.frequency, a.created_at, a.last_sent_at, a.ip_hash, u."emailVerified" as verified
    from user_alerts a join "auth_user" u on u.id = a.user_id
    where a.user_id = ${userId} and a.confirmed
    order by a.created_at`;
  if (!rows.length) return { ok: false, status: 404, error: "You have no alerts yet. Save a search as an alert first." };
  if (!rows[0].verified && !rows.some((r) => r.ip_hash)) return { ok: false, status: 403, error: "Confirm your email address first." };

  const perDay = Number(process.env.ALERT_EMAILS_PER_DAY ?? 80);
  const [{ mine, day }] = await sql<{ mine: number; day: number }[]>`
    select count(*) filter (where user_id = ${userId} and frequency = 'Test' and sent_at > now() - interval '1 hour')::int as mine,
           count(*) filter (where sent_at > now() - interval '24 hours')::int as day
    from alert_emails`;
  if (mine >= TEST_EMAILS_PER_HOUR) return { ok: false, status: 429, error: `You can send ${TEST_EMAILS_PER_HOUR} test emails an hour. Try again later.` };
  if (day >= perDay) return { ok: false, status: 429, error: "We've hit today's email limit. Try again tomorrow." };

  const on = rows.filter((a) => a.frequency !== "Off");
  const alerts: AlertRow[] = (on.length ? on : rows).map((a) => ({ ...a, frequency: a.frequency === "Off" ? "Daily digest" : a.frequency }));
  const hidden = (await sql<{ company: string }[]>`select company from user_hidden_companies where user_id = ${userId}`).map((r) => r.company);
  const digest = await buildDigest(userId, alerts[0].email, alerts, hidden, now, true);
  if (!digest) return { ok: false, status: 422, error: "No live jobs match your alerts right now, so there's nothing to send." };
  const msg = renderDigest(digest);
  const jobs = digest.sections.reduce((n, x) => n + x.total, 0);
  try {
    const providerId = await sendEmail({
      to: alerts[0].email,
      from: process.env.ALERTS_FROM || process.env.EMAIL_FROM?.replace(/<login@/, "<alerts@"),
      ...msg,
      subject: `[Test] ${msg.subject}`,
      headers: {
        "List-Unsubscribe": `<${oneClickUrl(userId)}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });
    await sql`insert into alert_emails (user_id, frequency, alerts, jobs, provider_id) values (${userId}, 'Test', ${digest.sections.length}, ${jobs}, ${providerId})`;
  } catch (e) {
    console.error("test alert email failed", userId, e instanceof Error ? e.message : e);
    return { ok: false, status: 502, error: "The email didn't send. Try again in a minute." };
  }
  return { ok: true, jobs, alerts: digest.sections.length };
}
