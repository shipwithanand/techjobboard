// Job alerts without an account. The person gives only an email address:
//  1. We find or quietly create an auth_user row for that address (emailVerified stays false
//     until they confirm) and save the alert with confirmed = false.
//  2. We send one confirm email. Its link opens /alerts/confirm, where a tap on the button
//     (a POST, because mail scanners open every link) turns the alert on.
//  3. From then on it's an ordinary alert: it goes out in the same combined email, with the same
//     unsubscribe and "Manage alerts" links. If they later sign in with that email, it's there.
// This browser keeps each alert's id and a signed key, so the Alerts tab can list, change and
// delete them without an account.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { describeFilters, emptyFilters } from "../filters";
import { CONFIRM_DAYS, confirmAlertEmail, GUEST_FREQS, normEmail } from "../guest-alert-email";
import type { AlertFrequency, Filters } from "../types";
import { notifyAlerts } from "./admin-notify";
import { readyDb } from "./db";
import { canSendEmail, EmailError, sendEmail } from "./email";
import { logEvent } from "./events";
import { siteUrl } from "./site";
import { ensureUserTables } from "./users";

/** Alerts one address (IP) may create per hour. */
const PER_IP_HOUR = 6;
/** Unconfirmed alerts (so confirm emails) one email address may get per day. */
const PENDING_PER_EMAIL_DAY = 3;
const MAX_ALERTS = 25;
/**
 * Off (Anand, Dec 12): an alert starts the moment it's submitted, with no confirm email, so more
 * people stick with it. Set ALERT_CONFIRM_EMAIL=1 to require the confirm email again. Every alert
 * email still has one-click unsubscribe, so someone signed up by mistake can stop it.
 */
const confirmFirst = () => process.env.ALERT_CONFIRM_EMAIL === "1";

function secret() {
  const s = process.env.ALERT_TOKEN_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is not set");
  return s;
}
const sign = (purpose: string, id: string) => createHmac("sha256", secret()).update(`${purpose}:${id}`).digest("base64url").slice(0, 32);
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Key this browser keeps to see, change and delete one alert it created. */
export const browserKey = (alertId: string) => sign("guest-alert", alertId);
export const checkBrowserKey = (alertId: string, key: unknown) => typeof key === "string" && !!alertId && same(browserKey(alertId), key);
/** Token in the confirm email's link. */
export const confirmToken = (alertId: string) => sign("confirm-alert", alertId);
export const checkConfirmToken = (alertId: string, t: unknown) => typeof t === "string" && !!alertId && same(confirmToken(alertId), t);
export const confirmUrl = (alertId: string) => `${siteUrl()}/alerts/confirm?${new URLSearchParams({ a: alertId, t: confirmToken(alertId) })}`;

export function ipHash(ip: string) {
  return createHash("sha256").update(`${secret()}:ip:${ip}`).digest("hex").slice(0, 32);
}

export type GuestStatus = "pending" | "on" | "off";
export interface GuestAlertView {
  id: string;
  key: string;
  email: string;
  name: string;
  filters: Filters;
  frequency: AlertFrequency;
  status: GuestStatus;
}

export type CreateResult = { ok: true; alert: GuestAlertView; emailed: boolean; created: boolean } | { ok: false; status: number; error: string };

const cleanFilters = (f: unknown): Partial<Filters> | null =>
  f && typeof f === "object" && !Array.isArray(f) && JSON.stringify(f).length < 4000 ? (f as Partial<Filters>) : null;
const isGuestFreq = (f: unknown): f is AlertFrequency => typeof f === "string" && (GUEST_FREQS as readonly string[]).includes(f);

interface Row {
  id: string;
  name: string;
  filters: Partial<Filters>;
  frequency: AlertFrequency;
  confirmed: boolean;
  email: string;
}
const view = (r: Row): GuestAlertView => ({
  id: r.id,
  key: browserKey(r.id),
  email: r.email,
  name: r.name,
  filters: { ...emptyFilters(), ...r.filters },
  frequency: r.frequency,
  status: !r.confirmed ? "pending" : r.frequency === "Off" ? "off" : "on",
});

/** Saves an alert for an email address and sends the confirm email. */
export async function createGuestAlert(input: { email: unknown; name: unknown; filters: unknown; frequency: unknown }, ip: string): Promise<CreateResult> {
  const email = normEmail(input.email);
  if (!email) return { ok: false, status: 400, error: "That email doesn't look right. Check it and try again." };
  const raw = cleanFilters(input.filters);
  if (!raw) return { ok: false, status: 400, error: "Something's off with this search. Try again." };
  const filters: Filters = { ...emptyFilters(), ...raw, minMatch: 0 };
  const name = (typeof input.name === "string" && input.name.trim() ? input.name.trim() : describeFilters(filters)).slice(0, 300);
  const frequency: AlertFrequency = isGuestFreq(input.frequency) ? input.frequency : "Daily digest";

  await ensureUserTables();
  const sql = await readyDb();
  const ipH = ipHash(ip);
  const [{ n: fromIp }] = await sql<{ n: number }[]>`
    select count(*)::int as n from user_alerts where ip_hash = ${ipH} and created_at > now() - interval '1 hour'`;
  if (fromIp >= PER_IP_HOUR) return { ok: false, status: 429, error: "You've made a lot of alerts in the last hour. Try again later." };

  // Find or create the person behind this email. Signing in later with it finds the same row.
  await sql`insert into "auth_user" ("id", "name", "email", "emailVerified") values (${randomUUID()}, '', ${email}, false) on conflict ("email") do nothing`;
  const [u] = await sql<{ id: string }[]>`select "id" from "auth_user" where lower("email") = ${email} limit 1`;
  if (!u) return { ok: false, status: 500, error: "Something went wrong. Try again." };

  // The same search for the same email again: reuse it.
  const [dupe] = await sql<Row[]>`
    select a.id, a.name, a.filters, a.frequency, a.confirmed, ${email} as email from user_alerts a
    where a.user_id = ${u.id} and a.filters = ${sql.json(filters as never)} limit 1`;
  if (dupe?.confirmed) return { ok: true, alert: view(dupe), emailed: false, created: false };

  if (!confirmFirst()) {
    let id = dupe?.id;
    if (id) {
      // Left waiting from when confirm emails were on: switch it on now.
      await sql`update user_alerts set confirmed = true, frequency = ${frequency} where id = ${id}`;
    } else {
      const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from user_alerts where user_id = ${u.id}`;
      if (total >= MAX_ALERTS) return { ok: false, status: 409, error: `This email already has ${MAX_ALERTS} alerts. Delete one from the link in any alert email first.` };
      id = randomUUID();
      await sql`insert into user_alerts (id, user_id, name, filters, frequency, confirmed, ip_hash)
                values (${id}, ${u.id}, ${name}, ${sql.json(filters as never)}, ${frequency}, true, ${ipH})`;
    }
    notifyAlerts(u.id, [{ name, filters, frequency }]);
    await logEvent("alert", { from: "email_only" });
    return { ok: true, alert: view({ id, name, filters, frequency, confirmed: true, email }), emailed: false, created: true };
  }

  let id = dupe?.id;
  if (!id) {
    const [{ total, pending }] = await sql<{ total: number; pending: number }[]>`
      select count(*)::int as total, count(*) filter (where not confirmed and created_at > now() - interval '24 hours')::int as pending
      from user_alerts where user_id = ${u.id}`;
    if (total >= MAX_ALERTS) return { ok: false, status: 409, error: `This email already has ${MAX_ALERTS} alerts. Delete one from the link in any alert email first.` };
    if (pending >= PENDING_PER_EMAIL_DAY) return { ok: false, status: 429, error: "We've already sent this email a few confirm links today. Check its inbox (and spam) for them." };
    id = randomUUID();
    await sql`insert into user_alerts (id, user_id, name, filters, frequency, confirmed, ip_hash)
              values (${id}, ${u.id}, ${name}, ${sql.json(filters as never)}, ${frequency}, false, ${ipH})`;
  }

  // Sending the confirm email needs the email key here. (Without confirm, nothing is sent now:
  // the scheduled alert run sends from production, so previews without the key still work.)
  if (!canSendEmail() && process.env.NODE_ENV === "production") {
    if (!dupe) await sql`delete from user_alerts where id = ${id} and not confirmed`;
    return { ok: false, status: 503, error: "Email alerts aren't set up yet. Try again later." };
  }
  // Confirm emails share the alert emails' daily limit (Resend free plan: 100 a day in total).
  const perDay = Number(process.env.ALERT_EMAILS_PER_DAY ?? 80);
  const [{ day }] = await sql<{ day: number }[]>`select count(*)::int as day from alert_emails where sent_at > now() - interval '24 hours'`;
  if (day >= perDay) return { ok: false, status: 429, error: "We've hit today's email limit. Please try again tomorrow." };
  try {
    const msg = confirmAlertEmail({ confirmUrl: confirmUrl(id), siteUrl: siteUrl(), alertName: name, summary: describeFilters(filters), frequency });
    const providerId = await sendEmail({ to: email, from: process.env.ALERTS_FROM || process.env.EMAIL_FROM?.replace(/<login@/, "<alerts@"), ...msg });
    await sql`insert into alert_emails (user_id, frequency, alerts, jobs, provider_id) values (${u.id}, 'Confirm', 1, 0, ${providerId})`;
  } catch (e) {
    console.error("confirm email failed", e instanceof Error ? e.message : e);
    if (!dupe) await sql`delete from user_alerts where id = ${id} and not confirmed`;
    const status = e instanceof EmailError && e.status === 429 ? 429 : 502;
    return { ok: false, status, error: "We couldn't send the email. Try again in a minute." };
  }
  return { ok: true, alert: view({ id, name, filters, frequency, confirmed: false, email }), emailed: true, created: !dupe };
}

/** Turns an alert on from its confirm link. Returns its name, or null for a bad or old link. */
export async function confirmGuestAlert(alertId: string, token: string): Promise<{ name: string; email: string; frequency: AlertFrequency; already: boolean } | null> {
  if (!checkConfirmToken(alertId, token)) return null;
  await ensureUserTables();
  const sql = await readyDb();
  const [a] = await sql<{ user_id: string; name: string; filters: unknown; frequency: AlertFrequency; confirmed: boolean; email: string; fresh: boolean }[]>`
    select a.user_id, a.name, a.filters, a.frequency, a.confirmed, u.email,
           a.created_at > now() - make_interval(days => ${CONFIRM_DAYS}) as fresh
    from user_alerts a join "auth_user" u on u.id = a.user_id where a.id = ${alertId}`;
  if (!a) return null;
  if (a.confirmed) return { name: a.name, email: a.email, frequency: a.frequency, already: true };
  if (!a.fresh) return null;
  await sql.begin(async (tx) => {
    // Emails start from now, not from when the alert was made.
    await tx`update user_alerts set confirmed = true, last_sent_at = now() where id = ${alertId}`;
    await tx`update "auth_user" set "emailVerified" = true, "updatedAt" = now() where id = ${a.user_id}`;
  });
  notifyAlerts(a.user_id, [{ name: a.name, filters: a.filters, frequency: a.frequency }]);
  await logEvent("alert", { from: "email_only" });
  return { name: a.name, email: a.email, frequency: a.frequency, already: false };
}

/** Peek at an alert for the confirm page, without changing it. */
export async function guestAlertForConfirm(alertId: string, token: string) {
  if (!checkConfirmToken(alertId, token)) return null;
  await ensureUserTables();
  const sql = await readyDb();
  const [a] = await sql<{ name: string; email: string; filters: Partial<Filters>; frequency: AlertFrequency; confirmed: boolean; fresh: boolean }[]>`
    select a.name, u.email, a.filters, a.frequency, a.confirmed, a.created_at > now() - make_interval(days => ${CONFIRM_DAYS}) as fresh
    from user_alerts a join "auth_user" u on u.id = a.user_id where a.id = ${alertId}`;
  return a ? { ...a, filters: { ...emptyFilters(), ...a.filters } as Filters } : null;
}

const parseRefs = (refs: unknown) =>
  (Array.isArray(refs) ? refs : [])
    .slice(0, 50)
    .map((r) => r as { id?: unknown; key?: unknown })
    .filter((r): r is { id: string; key: string } => typeof r?.id === "string" && checkBrowserKey(r.id, r.key));

/** The current state of the alerts this browser made. Ones that were deleted are left out. */
export async function guestAlertStatus(refs: unknown): Promise<GuestAlertView[]> {
  const ok = parseRefs(refs);
  if (!ok.length) return [];
  await ensureUserTables();
  const sql = await readyDb();
  const rows = await sql<Row[]>`
    select a.id, a.name, a.filters, a.frequency, a.confirmed, u.email
    from user_alerts a join "auth_user" u on u.id = a.user_id where a.id = any(${ok.map((r) => r.id)}::text[])`;
  const order = new Map(ok.map((r, i) => [r.id, i]));
  return rows.sort((x, y) => order.get(x.id)! - order.get(y.id)!).map(view);
}

export async function updateGuestAlert(id: string, key: unknown, frequency: unknown): Promise<boolean> {
  if (!checkBrowserKey(id, key) || !(typeof frequency === "string" && ["Instant", "Daily digest", "Weekly", "Off"].includes(frequency))) return false;
  await ensureUserTables();
  const sql = await readyDb();
  // Switching back on starts from now, so there's no backlog.
  await sql`update user_alerts set frequency = ${frequency}, last_sent_at = case when frequency = 'Off' then now() else last_sent_at end where id = ${id}`;
  return true;
}

export async function deleteGuestAlert(id: string, key: unknown): Promise<boolean> {
  if (!checkBrowserKey(id, key)) return false;
  await ensureUserTables();
  const sql = await readyDb();
  await sql`delete from user_alerts where id = ${id}`;
  return true;
}

/* ---------- the "Manage alerts" page from any alert email (signed link, no sign-in) ---------- */

export async function listForEmailLink(userId: string): Promise<{ email: string; alerts: Omit<GuestAlertView, "key">[] } | null> {
  await ensureUserTables();
  const sql = await readyDb();
  const [u] = await sql<{ email: string }[]>`select email from "auth_user" where id = ${userId}`;
  if (!u) return null;
  const rows = await sql<Row[]>`
    select id, name, filters, frequency, confirmed, ${u.email} as email from user_alerts
    where user_id = ${userId} and confirmed order by created_at`;
  return { email: u.email, alerts: rows.map((r) => { const { key: _k, ...v } = view(r); return v; }) };
}

export async function changeFromEmailLink(userId: string, op: { id: unknown; frequency?: unknown; delete?: unknown }): Promise<boolean> {
  if (typeof op.id !== "string" || !op.id) return false;
  await ensureUserTables();
  const sql = await readyDb();
  if (op.delete === true) {
    await sql`delete from user_alerts where id = ${op.id} and user_id = ${userId}`;
    return true;
  }
  const f = op.frequency;
  if (!(typeof f === "string" && ["Instant", "Daily digest", "Weekly", "Off"].includes(f))) return false;
  await sql`update user_alerts set frequency = ${f}, last_sent_at = case when frequency = 'Off' then now() else last_sent_at end where id = ${op.id} and user_id = ${userId}`;
  return true;
}
