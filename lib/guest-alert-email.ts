// Alerts without an account: the person types an email, we send ONE confirm email, and the alert
// starts after they tap its button. Pure helpers (no database or env), shared by the API and tests.
import type { AlertFrequency } from "./types";

export const GUEST_FREQS = ["Daily digest", "Instant", "Weekly"] as const satisfies readonly AlertFrequency[];
/** How long the confirm link works. */
export const CONFIRM_DAYS = 7;

/** Lower-cased, trimmed email, or null when it doesn't look like one. */
export function normEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@"<>(),;:]+@[^\s@"<>(),;:]+\.[a-z]{2,}$/.test(e)) return null;
  return e;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const HOW: Record<string, string> = {
  Instant: "Emails within about 2 hours of new jobs",
  "Daily digest": "At most one email a day, when there are new jobs",
  Weekly: "One email on Monday mornings",
};

export interface ConfirmEmail {
  confirmUrl: string;
  siteUrl: string;
  alertName: string;
  /** The alert's filters in words. */
  summary: string;
  frequency: string;
}

/** The "Confirm your job alert" email. */
export function confirmAlertEmail(c: ConfirmEmail) {
  const how = HOW[c.frequency] ?? HOW["Daily digest"];
  const subject = `Confirm your job alert: ${c.alertName}`.slice(0, 140);
  const text = [
    "Someone (hopefully you) asked TechJobBoard to email new jobs to this address.",
    "",
    `Your alert: ${c.alertName}`,
    c.summary !== c.alertName ? `Matches: ${c.summary}` : "",
    how,
    "",
    `Turn it on: ${c.confirmUrl}`,
    "",
    `The link works for ${CONFIRM_DAYS} days. No account or password needed.`,
    "Didn't ask for this? Just ignore it. We won't email you again.",
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
  const ink = "#1d1a2b";
  const mute = "#6c6782";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body bgcolor="#fff7ec" style="margin:0;padding:0;background-color:#fff7ec;font-family:Nunito,'Segoe UI',Helvetica,Arial,sans-serif;color:${ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#fff7ec" style="background-color:#fff7ec"><tr><td align="center" style="padding:20px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 2px 14px"><a href="${esc(c.siteUrl)}" style="text-decoration:none;color:${ink};font-size:21px;font-weight:900"><span style="background-color:#ffd43b;border-radius:6px;padding:0 5px">tech</span>jobboard</a></td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;border:2px solid ${ink};border-bottom-width:5px;border-radius:18px;padding:22px 22px 20px">
<div style="font-size:24px;line-height:29px;font-weight:900">Confirm your job alert</div>
<div style="font-size:15px;line-height:22px;font-weight:700;color:${mute};margin-top:6px">Someone (hopefully you) asked us to email new jobs to this address. Tap below to turn it on.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0"><tr><td bgcolor="#fff3bf" style="background-color:#fff3bf;border:2px solid ${ink};border-radius:14px;padding:12px 14px">
<div style="font-size:12px;font-weight:800;color:${mute};text-transform:uppercase;letter-spacing:.06em">&#128276; Your alert</div>
<div style="font-size:18px;font-weight:900;line-height:23px">${esc(c.alertName)}</div>
<div style="font-size:13px;color:${mute};font-weight:700;line-height:19px">${esc(how)}</div>
</td></tr></table>
<a href="${esc(c.confirmUrl)}" style="display:block;text-align:center;background-color:#ff5d8f;color:#ffffff;border:2px solid ${ink};border-bottom-width:5px;border-radius:999px;padding:13px 18px;font-weight:900;font-size:16px;text-decoration:none">Yes, send me these jobs</a>
<div style="font-size:13px;line-height:19px;color:${mute};font-weight:700;margin-top:14px;text-align:center">This link works for ${CONFIRM_DAYS} days. No account or password needed.</div>
</td></tr>
<tr><td style="padding:20px 6px 0;font-size:12px;line-height:18px;color:${mute};text-align:center;font-weight:700">
Didn't ask for this? Just ignore it. We won't email you again.<br>TechJobBoard &middot; tech jobs straight from the company. Always free.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}
