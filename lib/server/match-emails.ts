// The daily top-10 email (AI matching). Runs with the alert emails after every collection; each
// person with daily_email on gets one email a day, after 7:00 AM US Eastern, with their best
// matches among jobs we first saw since their last one (at most the last DAILY_WINDOW_H = 78 hours, so Monday's covers the weekend). Nothing is
// sent when there's no match of MIN_SCORE or more. Shares the email limit with alert emails
// (counted in alert_emails, frequency 'Top matches'), and goes out after them.
import { renderDigest, type Digest } from "../alert-email";
import { emailLink } from "../events";
import { FEATURES } from "../features";
import { jobPath } from "../job-url";
import { checkEmailToken, DAILY_WINDOW_H, emailToken, isDue } from "./alerts";
import { readyDb } from "./db";
import { canSendEmail, EmailError, sendEmail } from "./email";
import { fromRow, topMatches } from "./profiles";
import { siteUrl } from "./site";
import { ensureUserTables } from "./users";

const H = 3_600_000;
export const MATCHES_PER_EMAIL = 10;
export const MIN_SCORE = Number(process.env.MATCH_EMAIL_MIN_SCORE ?? 50);

export function stopMatchEmailsUrl(userId: string) {
  return `${siteUrl()}/api/email/matches?${new URLSearchParams({ u: userId, t: emailToken(userId) })}`;
}

/** Turns the daily top-matches email off (from the email's link). */
export async function stopMatchEmails(userId: string, token: string): Promise<boolean> {
  if (!checkEmailToken(userId, token)) return false;
  await ensureUserTables();
  const sql = await readyDb();
  await sql`update user_profiles set daily_email = false where user_id = ${userId}`;
  return true;
}

export interface MatchEmailSummary {
  due: number;
  sent: number;
  empty: number;
  failed: number;
  deferred: number;
  dryRun: boolean;
  skipped?: string;
}

const dateLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" }).format(d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runMatchEmails(opts: { budgetMs?: number; dryRun?: boolean; onlyEmail?: string; now?: Date } = {}): Promise<MatchEmailSummary> {
  const s: MatchEmailSummary = { due: 0, sent: 0, empty: 0, failed: 0, deferred: 0, dryRun: opts.dryRun ?? !canSendEmail() };
  if (!FEATURES.aiMatch) {
    s.skipped = "AI matching is off";
    return s;
  }
  const started = Date.now();
  const budget = opts.budgetMs ?? 120_000;
  const now = opts.now ?? new Date();
  await ensureUserTables();
  const sql = await readyDb();

  const perDay = Number(process.env.ALERT_EMAILS_PER_DAY ?? 80);
  const perMonth = Number(process.env.ALERT_EMAILS_PER_MONTH ?? 2700);
  const [{ day, month }] = await sql<{ day: number; month: number }[]>`
    select count(*) filter (where sent_at > now() - interval '24 hours')::int as day,
           count(*) filter (where sent_at > now() - interval '30 days')::int as month
    from alert_emails`;
  let left = Math.max(0, Math.min(perDay - day, perMonth - month));

  const rows = await sql<(Parameters<typeof fromRow>[0] & { user_id: string; email: string; created_at: Date; last_match_email_at: Date | null })[]>`
    select p.*, u.email from user_profiles p join "auth_user" u on u.id = p.user_id
    where p.daily_email and u."emailVerified"
      ${opts.onlyEmail ? sql`and lower(u.email) = lower(${opts.onlyEmail})` : sql``}
    order by p.created_at`;
  const due = rows.filter((r) => isDue("Daily digest", r.last_match_email_at, r.created_at, now));
  s.due = due.length;
  const site = siteUrl();

  for (const r of due) {
    if (Date.now() - started > budget || left <= 0) {
      s.deferred++;
      continue;
    }
    try {
      const p = fromRow(r);
      const hidden = (await sql<{ company: string }[]>`select company from user_hidden_companies where user_id = ${r.user_id}`).map((x) => x.company);
      const after = new Date(Math.max((r.last_match_email_at ?? new Date(now.getTime() - 24 * H)).getTime(), now.getTime() - DAILY_WINDOW_H * H));
      const m = await topMatches(p, { limit: MATCHES_PER_EMAIL, minScore: MIN_SCORE, hidden, userId: r.user_id, firstSeen: { after, before: now } });
      if (!m.jobs.length) {
        if (!s.dryRun) await sql`update user_profiles set last_match_email_at = ${now} where user_id = ${r.user_id}`;
        s.empty++;
        continue;
      }
      const digest: Digest = {
        kind: "matches",
        frequency: "Daily digest",
        sections: [
          {
            alertName: "Your top matches",
            summary: [p.titles?.length ? p.titles.join(", ") : p.roles.join(", ") || "Any tech role", p.level, p.setting, p.minPay ? `$${p.minPay}k+` : ""].filter(Boolean).join(" · "),
            total: m.jobs.length,
            searchUrl: emailLink(site, "/for-you", "matches"),
            jobs: m.jobs.map((j) => ({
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
              match: m.scores[j.id],
            })),
          },
        ],
        siteUrl: site,
        manageUrl: `${site}/profile`,
        unsubscribeUrl: stopMatchEmailsUrl(r.user_id),
        email: r.email,
        dateLabel: dateLabel(now),
      };
      const msg = renderDigest(digest);
      if (s.dryRun) {
        console.log(`[dry run] ${r.email}: ${msg.subject}`);
        s.sent++;
        continue;
      }
      const providerId = await sendEmail({
        to: r.email,
        from: process.env.ALERTS_FROM || process.env.EMAIL_FROM?.replace(/<login@/, "<alerts@"),
        ...msg,
        headers: { "List-Unsubscribe": `<${stopMatchEmailsUrl(r.user_id)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
      await sql.begin(async (tx) => {
        await tx`update user_profiles set last_match_email_at = ${now} where user_id = ${r.user_id}`;
        await tx`insert into alert_emails (user_id, frequency, alerts, jobs, provider_id) values (${r.user_id}, 'Top matches', 1, ${m.jobs.length}, ${providerId})`;
      });
      s.sent++;
      left--;
      await sleep(600);
    } catch (e) {
      s.failed++;
      console.error("match email failed", r.user_id, e instanceof Error ? e.message : e);
      if (e instanceof EmailError && e.status === 429) left = 0;
    }
  }
  return s;
}
