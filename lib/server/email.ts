// Sends email through Resend's HTTP API (free tier: 3,000 emails a month, 100 a day).
// No SDK: one fetch call. Without RESEND_API_KEY, emails are printed to the server log
// in development and refused in production.

import { CONTACT_EMAIL } from "../contact";

const FROM = process.env.EMAIL_FROM ?? "TechJobBoard <login@techjobboard.dev>";
// Replies to any email go to the contact inbox. EMAIL_REPLY_TO="" turns it off.
const REPLY_TO = process.env.EMAIL_REPLY_TO ?? CONTACT_EMAIL;

export const canSendEmail = () => !!process.env.RESEND_API_KEY;

export async function sendEmail(msg: { to: string; subject: string; html: string; text: string; from?: string; headers?: Record<string, string> }): Promise<string | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV !== "production") {
      console.log(`\n[email to ${msg.to}] ${msg.subject}\n${msg.text}\n`);
      return null;
    }
    throw new Error("Email sending is not set up (RESEND_API_KEY is missing)");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: msg.from ?? FROM, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(REPLY_TO ? { reply_to: REPLY_TO } : {}), ...(msg.headers ? { headers: msg.headers } : {}) }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("resend failed", res.status, body.slice(0, 300));
    throw new EmailError(res.status);
  }
  const data = (await res.json().catch(() => null)) as { id?: string } | null;
  return data?.id ?? null;
}

export class EmailError extends Error {
  constructor(readonly status: number) {
    super(`Email provider error ${status}`);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function signInEmail(link: string) {
  const text = `Here's your link to sign in to TechJobBoard:\n\n${link}\n\nIt works once and expires in 15 minutes. If you didn't ask for it, you can ignore this email.`;
  const html = `<!doctype html><html><body style="margin:0;background:#fff7ec;font-family:Nunito,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1b2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:460px;background:#fff;border:2px solid #1d1b2e;border-radius:16px" cellpadding="0" cellspacing="0"><tr><td style="padding:28px">
<p style="margin:0 0 18px;font-size:20px;font-weight:900"><span style="background:#ffd84d;padding:0 4px;border-radius:4px">tech</span>jobboard</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">Tap the button to sign in. No password needed.</p>
<p style="margin:0 0 22px"><a href="${esc(link)}" style="display:inline-block;background:#1d1b2e;color:#fff;text-decoration:none;font-weight:800;padding:12px 22px;border-radius:999px">Sign in to TechJobBoard</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#5b5870">The link works once and expires in 15 minutes. If you didn't ask for it, ignore this email and nothing happens.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: "Your TechJobBoard sign-in link", html, text };
}
