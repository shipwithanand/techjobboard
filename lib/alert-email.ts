// The job alert email: one message per person that holds every alert with new jobs.
// Email-safe HTML: tables, inline styles, no web fonts required (Nunito when the reader has it),
// no box-shadow (Gmail drops it), so the site's "chunky card" look comes from a thick bottom border.
// Pure function: no database or env access, so the preview script and tests can call it directly.

export type DigestFrequency = "Instant" | "Daily digest" | "Weekly";

export interface DigestJob {
  url: string;
  title: string;
  company: string;
  /** Background for the company's letter tile (shown when there is no logo or images are off). */
  color: string;
  /** Absolute URL of the company's icon (our /api/logo), when we know its website. */
  logoUrl?: string;
  location: string;
  setting: string;
  /** Yearly pay band in thousands of USD. */
  pay: [number, number] | null;
  postedHoursAgo: number;
  visa?: "yes" | "no" | null;
  /** Match % (daily top-matches email only). */
  match?: number;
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
  /** "matches" = the daily top-10 email from AI matching (one section, jobs ranked by match %). */
  kind?: "alerts" | "matches";
  frequency: DigestFrequency;
  sections: DigestSection[];
  siteUrl: string;
  manageUrl: string;
  unsubscribeUrl: string;
  /** Link that switches every alert in this email to the given frequency (after a confirm tap). */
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
  if (d.kind === "matches") {
    const n = d.sections[0]?.jobs.length ?? 0;
    const { names, more } = topCompanies(d, 2);
    return `Your top ${n === 1 ? "match" : `${n} matches`} today${names.length ? `: ${names.join(", ")}${more ? " and more" : ""}` : ""}`;
  }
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

// Gmail keeps background-color but drops the `background` shorthand, so colors are always
// set with background-color, plus bgcolor on table cells for older clients.
const pill = (text: string, bg: string, color = C.ink) =>
  `<span style="display:inline-block;background-color:${bg};color:${color};border-radius:999px;padding:1px 8px;margin:0 4px 4px 0;font-size:12px;font-weight:800;line-height:18px;white-space:nowrap">${esc(text)}</span>`;

/** The company's logo on a white tile; with images off, its first letter on the company color shows instead. */
function logo(j: DigestJob): string {
  const letter = esc(j.company[0] ?? "?");
  const inner = j.logoUrl
    ? `<img src="${esc(j.logoUrl)}" width="24" height="24" alt="${letter}" style="display:block;margin:5px auto;width:24px;height:24px;border:0;font-weight:900;font-size:15px;line-height:24px;color:${C.ink}">`
    : letter;
  const bg = j.logoUrl ? "#ffffff" : esc(j.color);
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="34"><tr><td width="34" height="34" align="center" valign="middle" bgcolor="${bg}" style="width:34px;height:34px;border:2px solid ${C.ink};border-radius:10px;background-color:${bg};text-align:center;font-weight:900;font-size:15px;line-height:34px;color:${C.ink}">${inner}</td></tr></table>`;
}

function jobRow(j: DigestJob, last: boolean): string {
  const tags = [
    j.match != null ? pill(`${j.match}% match`, j.match >= 75 ? C.pink : C.lil, j.match >= 75 ? "#ffffff" : C.lilink) : "",
    payText(j.pay) ? pill(payText(j.pay), C.mint) : "",
    j.setting ? pill(j.setting, C.lil, C.lilink) : "",
    j.visa === "yes" ? pill("Sponsors visas", C.sun) : "",
  ].join("");
  return `<tr><td style="padding:12px 14px 8px;${last ? "" : `border-bottom:2px solid ${C.line}`}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="44" valign="top">${logo(j)}</td>
<td valign="top" style="padding-left:6px">
<a href="${esc(j.url)}" style="color:${C.ink};text-decoration:none;font-weight:900;font-size:15px;line-height:20px">${esc(j.title)}</a>
<div style="font-size:13px;color:${C.mute};line-height:18px;margin:1px 0 6px">${esc(j.company)} · ${esc(j.location)} · ${agoText(j.postedHoursAgo)}</div>
<div>${tags}</div>
</td>
<td width="32" valign="middle" align="right"><a href="${esc(j.url)}" style="display:inline-block;width:26px;height:26px;line-height:24px;border:2px solid ${C.ink};border-radius:999px;text-align:center;color:${C.ink};font-weight:900;text-decoration:none;font-size:14px;background-color:#ffffff">→</a></td>
</tr></table></td></tr>`;
}

function section(s: DigestSection, kind: Digest["kind"]): string {
  const more = s.total - s.jobs.length;
  if (kind === "matches") {
    return `<tr><td style="padding:22px 2px 10px">
<div style="font-size:12px;font-weight:800;color:${C.mute};text-transform:uppercase;letter-spacing:.06em">⭐ Best matches first</div>
<div style="font-size:13px;color:${C.mute};line-height:18px">${esc(s.summary)}</div></td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;border:2px solid ${C.ink};border-bottom-width:5px;border-radius:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${s.jobs.map((j, i) => jobRow(j, i === s.jobs.length - 1)).join("\n")}</table>
</td></tr>
<tr><td style="padding:10px 2px 0">
<a href="${esc(s.searchUrl)}" style="display:inline-block;background-color:#ffffff;color:${C.ink};border:2px solid ${C.ink};border-radius:999px;padding:8px 16px;font-weight:900;font-size:14px;text-decoration:none">See all your matches →</a>
</td></tr>`;
  }
  return `<tr><td style="padding:22px 2px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle"><div style="font-size:12px;font-weight:800;color:${C.mute};text-transform:uppercase;letter-spacing:.06em">🔔 Your alert</div>
<div style="font-size:18px;font-weight:900;line-height:23px;color:${C.ink}">${esc(s.alertName)}</div>
<div style="font-size:13px;color:${C.mute};line-height:18px">${esc(s.summary)}</div></td>
<td valign="middle" align="right" width="90"><span style="display:inline-block;background-color:${C.pink};color:#ffffff;border-radius:999px;padding:4px 11px;font-weight:900;font-size:13px;white-space:nowrap">${s.total} new</span></td>
</tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;border:2px solid ${C.ink};border-bottom-width:5px;border-radius:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${s.jobs.map((j, i) => jobRow(j, i === s.jobs.length - 1)).join("\n")}</table>
</td></tr>
<tr><td style="padding:10px 2px 0">
<a href="${esc(s.searchUrl)}" style="display:inline-block;background-color:#ffffff;color:${C.ink};border:2px solid ${C.ink};border-radius:999px;padding:8px 16px;font-weight:900;font-size:14px;text-decoration:none">${more > 0 ? `See all ${s.total} new jobs →` : "Open this search →"}</a>
</td></tr>`;
}

export function digestHtml(d: Digest): string {
  const total = digestTotal(d);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<title>${esc(digestSubject(d))}</title></head>
<body bgcolor="${C.bg}" style="margin:0;padding:0;background-color:${C.bg};font-family:${FONT};color:${C.ink};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(digestPreheader(d))}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.bg}" style="background-color:${C.bg}"><tr><td align="center" bgcolor="${C.bg}" style="padding:20px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">

<tr><td style="padding:0 2px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><a href="${esc(d.siteUrl)}" style="text-decoration:none;color:${C.ink};font-size:21px;font-weight:900"><span style="background-color:${C.sun};border-radius:6px;padding:0 5px">tech</span>jobboard</a></td>
<td align="right" style="font-size:13px;font-weight:700;color:${C.mute}">${esc(d.dateLabel)}</td>
</tr></table></td></tr>

<tr><td bgcolor="${C.sun}" style="background-color:${C.sun};border:2px solid ${C.ink};border-bottom-width:5px;border-radius:18px;padding:16px 18px">
${d.kind === "matches"
    ? `<div style="font-size:24px;line-height:29px;font-weight:900">Your top ${plural(d.sections[0]?.jobs.length ?? 0, "match", "matches")} today</div>
<div style="font-size:14px;line-height:20px;font-weight:700;margin-top:3px">New jobs from the last day that fit your profile best.</div>`
    : `<div style="font-size:24px;line-height:29px;font-weight:900">${plural(total, "new job")} for you</div>
<div style="font-size:14px;line-height:20px;font-weight:700;margin-top:3px">Posted ${sinceWords[d.frequency]}, matching ${d.sections.length === 1 ? "your alert" : `your ${d.sections.length} alerts`}.</div>`}
</td></tr>

${d.sections.map((x) => section(x, d.kind)).join("\n")}

<tr><td style="padding:24px 4px 0;font-size:12px;line-height:18px;color:${C.mute};text-align:center">
<a href="${esc(d.manageUrl)}" style="color:${C.ink};font-weight:800">${d.kind === "matches" ? "Edit your profile" : "Manage alerts"}</a> &nbsp;·&nbsp;
<a href="${esc(d.unsubscribeUrl)}" style="color:${C.ink};font-weight:800">${d.kind === "matches" ? "Stop these emails" : "Unsubscribe"}</a><br>
Sent to ${esc(d.email)} because ${d.kind === "matches" ? "you asked for your top matches every morning" : "you saved job alerts"} on TechJobBoard.<br>
Every job comes straight from the employer's own careers page. Always free.
</td></tr>

</table></td></tr></table>
</body></html>`;
}

export function digestText(d: Digest): string {
  const total = digestTotal(d);
  if (d.kind === "matches") {
    const lines = [`Your top matches today (${d.dateLabel})`, ""];
    for (const j of d.sections[0]?.jobs ?? []) {
      const extra = [j.match != null ? `${j.match}% match` : "", payText(j.pay), j.setting, agoText(j.postedHoursAgo)].filter(Boolean).join(" · ");
      lines.push(`${j.title} at ${j.company}`, `${j.location} · ${extra}`, j.url, "");
    }
    lines.push(`All your matches: ${d.sections[0]?.searchUrl ?? d.siteUrl}`, `Edit your profile: ${d.manageUrl}`, `Stop these emails: ${d.unsubscribeUrl}`);
    return lines.join("\n");
  }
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
