// Short emails to the site owner (ADMIN_NOTIFY_EMAIL) when someone signs up or creates an
// alert. Pure functions here so they can be tested; sending lives in lib/server/admin-notify.ts.

export type AdminNotice =
  | { kind: "signup"; email: string; name?: string; method: string; userNumber?: number }
  | { kind: "alert"; email: string; alerts: { name: string; criteria: string; frequency: string }[]; fromFirstSignIn?: boolean };

/** Notices skipped earlier because of the daily cap, mentioned in the next one that goes out. */
export interface Missed {
  signup: number;
  alert: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (s: string, max = 120) => s.replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Dec 11, 5:48 PM ET" */
export function whenET(d: Date): string {
  const s = d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${s} ET`;
}

export function adminNoticeEmail(n: AdminNotice, at: Date, site: string, missed: Missed = { signup: 0, alert: 0 }) {
  const who = oneLine(n.email, 200);
  let subject: string;
  const rows: [string, string][] = [];
  if (n.kind === "signup") {
    subject = `New sign-up: ${who}`;
    rows.push(["Email", who]);
    if (n.name && n.name !== n.email) rows.push(["Name", oneLine(n.name)]);
    rows.push(["Signed up with", n.method]);
    if (n.userNumber) rows.push(["Total accounts", String(n.userNumber)]);
  } else {
    const first = n.alerts[0];
    subject = n.alerts.length === 1 ? `New alert: ${oneLine(first.name, 60)} (${who})` : `${n.alerts.length} new alerts (${who})`;
    rows.push(["Email", who]);
    for (const a of n.alerts) rows.push([oneLine(a.name, 80), `${oneLine(a.criteria, 300)} · ${a.frequency}`]);
    if (n.fromFirstSignIn) rows.push(["Note", "Saved before signing in, added at first sign-in"]);
  }
  rows.push(["When", whenET(at)]);

  const missedText =
    missed.signup + missed.alert > 0
      ? `Earlier notices not emailed (over the daily limit or a send error): ${[missed.signup ? plural(missed.signup, "sign-up") : "", missed.alert ? plural(missed.alert, "alert") : ""].filter(Boolean).join(" and ")}.`
      : "";

  const text = [...rows.map(([k, v]) => `${k}: ${v}`), ...(missedText ? ["", missedText] : []), "", site].join("\n");
  const html = `<!doctype html><html><body style="margin:0;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1d1b2e;font-size:14px">
<div style="padding:16px">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#5b5870;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`).join("\n")}
</table>
${missedText ? `<p style="margin:12px 0 0;color:#5b5870">${esc(missedText)}</p>` : ""}
<p style="margin:14px 0 0;font-size:12px;color:#8a8799"><a href="${esc(site)}" style="color:#8a8799">${esc(site.replace(/^https?:\/\//, ""))}</a> · owner notice</p>
</div></body></html>`;
  return { subject, html, text };
}

/** How the person signed up, from the Better Auth endpoint that created the account. */
export const signupMethod = (path: string | undefined) => (path && /google/i.test(path) ? "Google" : "Email link");
