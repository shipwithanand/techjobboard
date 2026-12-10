// The job alert email: one message per person that holds every alert with new jobs.
// Email-safe HTML: tables, inline styles, no web fonts required (Nunito when the reader has it),
// no box-shadow (Gmail drops it), so the site's "chunky card" look comes from a thick bottom border.
// Pure function: no database or env access, so the preview script and tests can call it directly.

export type DigestFrequency = "Instant" | "Daily digest" | "Weekly";

export interface DigestJob {
  url: string;
  title: string;
  company: string;
  /** Background for the company's letter tile. */
  color: string;
  location: string;
  setting: string;
  /** Yearly pay band in thousands of USD. */
  pay: [number, number] | null;
  postedHoursAgo: number;
  visa?: "yes" | "no" | null;
}

export interface DigestSection {
  alertName: string;
  /** The alert's filters in words, e.g. "Senior · Backend · Remote · $150k+". */
  summary: string;
  /** All new matches for this alert; more than jobs.length when the list is cut. */
  total: number;
  /** /search link that shows this alert's results. */
  searchUrl: string;
  jobs: DigestJob[];
}

export interface Digest {
  frequency: DigestFrequency;
  sections: DigestSection[];
  siteUrl: string;
  manageUrl: string;
  unsubscribeUrl: string;
  /** Link that switches every alert in this email to the given frequency (after a confirm tap). */
  frequencyUrl: (f: DigestFrequency | "Off") => string;
  email: string;
  /** Shown at the top, e.g. "Thursday, Dec 10". */
  dateLabel: string;
}

/** Jobs shown per alert before "See all". */
export const JOBS_PER_ALERT = 5;

const C = {
  bg: "#fff7ec",
  card: "#ffffff",
  ink: "#1d1a2b",
  mute: "#6c6782",
  line: "#efe6d8",
  sun: "#ffd43b",
  pink: "#ff5d8f",
  mint: "#d3f9d8",
  lil: "#f1ecff",
  lilink: "#5b3fd1",
};
const FONT = "Nunito,'Segoe UI',Helvetica,Arial,sans-serif";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const payText = (p: [number, number] | null) => (!p ? "" : p[0] === p[1] ? `$${p[0]}k` : `$${p[0]}k–$${p[1]}k`);
const agoText = (h: number) => (h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`);
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

const sinceWords: Record<DigestFrequency, string> = {
  Instant: "since our last email",
  "Daily digest": "in the last day",
  Weekly: "in the last week",
};

export function digestTotal(d: Pick<Digest, "sections">) {
  return d.sections.reduce((n, s) => n + s.total, 0);
}

/** Companies in order of first appearance, for the subject line. */
function topCompanies(d: Digest, n: number) {
  const seen: string[] = [];
  for (const s of d.sections) for (const j of s.jobs) if (!seen.includes(j.company)) seen.push(j.company);
  return { names: seen.slice(0, n), more: seen.length > n };
}

export function digestSubject(d: Digest): string {
  const total = digestTotal(d);
  const head =
    d.sections.length === 1 ? `${plural(total, "new job")} for "${cut(d.sections[0].alertName, 34)}"` : `${plural(total, "new job")} for your alerts`;
  const { names, more } = topCompanies(d, 2);
  if (!names.length) return head;
  return `${head}: ${names.join(", ")}${more ? " and more" : ""}`;
}

/** The grey line inbox apps show after the subject. */
export function digestPreheader(d: Digest): string {
  const jobs = d.sections.flatMap((s) => s.jobs).slice(0, 3);
  return cut(jobs.map((j) => `${j.title} at ${j.company}`).join(" · "), 140);
}

const pill = (text: string, bg: string, color = C.ink) =>
  `<span style="display:inline-block;background:${bg};color:${color};border-radius:999px;padding:2px 9px;margin:0 4px 4px 0;font-size:12px;font-weight:800;line-height:18px;white-space:nowrap">${esc(text)}</span>`;

function jobCard(j: DigestJob): string {
  const tags = [
    payText(j.pay) ? pill(payText(j.pay), C.mint) : "",
    j.setting ? pill(j.setting, C.lil, C.lilink) : "",
    j.visa === "yes" ? pill("Sponsors visas", C.sun) : "",
    pill(agoText(j.postedHoursAgo), C.bg, C.mute),
  ].join("");
  return `<tr><td style="padding:0 0 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:2px solid ${C.ink};border-bottom-width:5px;border-radius:16px">
<tr><td style="padding:14px 14px 10px" valign="top" width="44">
<div style="width:40px;height:40px;line-height:40px;border:2px solid ${C.ink};border-radius:12px;background:${esc(j.color)};text-align:center;font-weight:900;font-size:18px;color:${C.ink}">${esc(j.company[0] ?? "?")}</div>
</td><td style="padding:14px 14px 10px 2px" valign="top">
<a href="${esc(j.url)}" style="color:${C.ink};text-decoration:none;font-weight:900;font-size:16px;line-height:21px">${esc(j.title)}</a>
<div style="color:${C.mute};font-size:13px;line-height:19px;margin:2px 0 8px">${esc(j.company)} · ${esc(j.location)}</div>
<div>${tags}</div>
<div style="margin-top:6px"><a href="${esc(j.url)}" style="color:${C.pink};font-weight:900;font-size:14px;text-decoration:none">View job →</a></div>
</td></tr></table></td></tr>`;
}

function section(s: DigestSection): string {
  const more = s.total - s.jobs.length;
  return `<tr><td style="padding:22px 0 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle"><div style="font-size:12px;font-weight:800;color:${C.mute};text-transform:uppercase;letter-spacing:.06em">🔔 Your alert</div>
<div style="font-size:19px;font-weight:900;line-height:24px;color:${C.ink}">${esc(s.alertName)}</div>
<div style="font-size:13px;color:${C.mute};line-height:18px;margin-top:2px">${esc(s.summary)}</div></td>
<td valign="middle" align="right" width="90"><span style="display:inline-block;background:${C.pink};color:#fff;border-radius:999px;padding:4px 11px;font-weight:900;font-size:13px;white-space:nowrap">${s.total} new</span></td>
</tr></table></td></tr>
${s.jobs.map(jobCard).join("\n")}
<tr><td style="padding:2px 0 6px">
<a href="${esc(s.searchUrl)}" style="display:inline-block;background:${C.card};color:${C.ink};border:2px solid ${C.ink};border-radius:999px;padding:9px 18px;font-weight:900;font-size:14px;text-decoration:none">${more > 0 ? `See all ${s.total} new jobs →` : "Open this search →"}</a>
</td></tr>`;
}

export function digestHtml(d: Digest): string {
  const total = digestTotal(d);
  const freqBtn = (f: DigestFrequency | "Off", label: string) => {
    const on = f === d.frequency;
    return `<a href="${esc(d.frequencyUrl(f))}" style="display:inline-block;margin:0 6px 8px 0;border:2px solid ${C.ink};border-radius:999px;padding:6px 14px;font-weight:900;font-size:13px;text-decoration:none;background:${on ? C.ink : C.card};color:${on ? C.bg : C.ink}">${on ? "✓ " : ""}${label}</a>`;
  };
  const when =
    d.frequency === "Instant" ? "as soon as new jobs match (we check every 2 hours)" : d.frequency === "Weekly" ? "every Monday morning" : "every morning";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<title>${esc(digestSubject(d))}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT};color:${C.ink};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(digestPreheader(d))}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">

<tr><td style="padding:0 2px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><a href="${esc(d.siteUrl)}" style="text-decoration:none;color:${C.ink};font-size:22px;font-weight:900"><span style="background:${C.sun};border-radius:7px;padding:0 5px">tech</span>jobboard</a></td>
<td align="right" style="font-size:13px;font-weight:700;color:${C.mute}">${esc(d.dateLabel)}</td>
</tr></table></td></tr>

<tr><td style="background:${C.sun};border:2px solid ${C.ink};border-bottom-width:6px;border-radius:20px;padding:22px 22px 20px">
<div style="font-size:28px;line-height:33px;font-weight:900">${plural(total, "new job")} for you</div>
<div style="font-size:15px;line-height:22px;font-weight:700;margin-top:6px">Posted ${sinceWords[d.frequency]} at companies hiring directly, matching ${d.sections.length === 1 ? "your alert" : `your ${d.sections.length} alerts`}.</div>
</td></tr>

${d.sections.map(section).join("\n")}

<tr><td style="padding:26px 0 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:2px solid ${C.ink};border-radius:16px"><tr><td style="padding:18px 18px 12px">
<div style="font-size:15px;font-weight:900;margin-bottom:4px">How often should we email you?</div>
<div style="font-size:13px;color:${C.mute};line-height:19px;margin-bottom:10px">You get this ${when}. Tap to change it for all your alerts.</div>
${freqBtn("Instant", "Instant")}${freqBtn("Daily digest", "Daily")}${freqBtn("Weekly", "Weekly")}${freqBtn("Off", "Pause")}
</td></tr></table>
</td></tr>

<tr><td style="padding:18px 4px 0;font-size:12px;line-height:18px;color:${C.mute};text-align:center">
<a href="${esc(d.manageUrl)}" style="color:${C.ink};font-weight:800">Manage alerts</a> &nbsp;·&nbsp;
<a href="${esc(d.unsubscribeUrl)}" style="color:${C.ink};font-weight:800">Unsubscribe from alert emails</a><br>
Sent to ${esc(d.email)} because you saved job alerts on TechJobBoard.<br>
Every job comes straight from the employer's own careers page. Always free.
</td></tr>

</table></td></tr></table>
</body></html>`;
}

export function digestText(d: Digest): string {
  const total = digestTotal(d);
  const lines = [`${plural(total, "new job")} for you (${d.dateLabel})`, ""];
  for (const s of d.sections) {
    lines.push(`== ${s.alertName} (${s.total} new) ==`, s.summary, "");
    for (const j of s.jobs) {
      const extra = [payText(j.pay), j.setting, j.visa === "yes" ? "Sponsors visas" : "", agoText(j.postedHoursAgo)].filter(Boolean).join(" · ");
      lines.push(`${j.title} at ${j.company}`, `${j.location} · ${extra}`, j.url, "");
    }
    lines.push(`See all: ${s.searchUrl}`, "");
  }
  lines.push(`Manage alerts: ${d.manageUrl}`, `Unsubscribe: ${d.unsubscribeUrl}`);
  return lines.join("\n");
}

export function renderDigest(d: Digest) {
  return { subject: digestSubject(d), html: digestHtml(d), text: digestText(d) };
}
