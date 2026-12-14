// Tell search engines when job pages open or close, so new jobs show up in hours, not weeks.
// - IndexNow (Bing, Yandex, Seznam, Naver...): free, no account; our key is served at /indexnow.txt.
// - Google Indexing API: only for job and livestream pages, which is what we have. Needs the
//   GOOGLE_INDEXING_KEY secret (a service account JSON key whose email is an Owner of the site in
//   Search Console). Default quota is 200 pings a day, so new jobs go first, newest first.
// Runs from scripts/ping-search.ts after each collector run; search_pings remembers what was sent.
import { createSign } from "node:crypto";
import type postgres from "postgres";
import { INDEXNOW_KEY } from "../indexnow";
import { jobPath } from "../job-url";

type Row = { id: string; title: string; company: string };
const urlOf = (base: string, r: Row) => base + jobPath({ id: Number(r.id), title: r.title, company: { name: r.company } });

/** IndexNow takes up to 10,000 URLs per request. */
export const INDEXNOW_BATCH = 10_000;

export function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export function indexNowBody(base: string, urls: string[]) {
  return { host: new URL(base).host, key: INDEXNOW_KEY, keyLocation: `${base}/indexnow.txt`, urlList: urls };
}

/** Signed JWT a Google service account trades for an access token. */
export function googleAssertion(key: { client_email: string; private_key: string }, now = Math.floor(Date.now() / 1000)): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/indexing",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url")}`;
}

/** How many Google pings this run may send: what's left of the day's quota, at most `perRun`. */
export function googleBudget(daily: number, sentLast24h: number, perRun: number): number {
  return Math.max(0, Math.min(perRun, daily - sentLast24h));
}

export interface PingSummary {
  indexnow: { open: number; closed: number; error?: string };
  google: { open: number; closed: number; skipped?: string; error?: string };
}

async function indexNow(sql: postgres.Sql, base: string, s: PingSummary) {
  const open = await sql<Row[]>`
    select j.id, j.title, c.name as company from jobs j join companies c on c.id = j.company_id
    left join search_pings p on p.job_id = j.id
    where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active and p.indexnow_open_at is null
    order by j.posted_at desc limit ${INDEXNOW_BATCH * 3}`;
  const closed = await sql<Row[]>`
    select j.id, j.title, c.name as company from jobs j join companies c on c.id = j.company_id
    join search_pings p on p.job_id = j.id
    where j.closed_at is not null and p.indexnow_open_at is not null and p.indexnow_closed_at is null
    limit ${INDEXNOW_BATCH}`;
  const all = [...open.map((r) => ({ r, closed: false })), ...closed.map((r) => ({ r, closed: true }))];
  for (const batch of chunks(all, INDEXNOW_BATCH)) {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(indexNowBody(base, batch.map((x) => urlOf(base, x.r)))),
      signal: AbortSignal.timeout(60_000),
    });
    // 200 = done, 202 = accepted (key check pending). 403/422 = key file not reachable or wrong host.
    if (res.status !== 200 && res.status !== 202) {
      s.indexnow.error = `IndexNow answered ${res.status}: ${(await res.text()).slice(0, 200)}`;
      return;
    }
    const openIds = batch.filter((x) => !x.closed).map((x) => x.r.id);
    const closedIds = batch.filter((x) => x.closed).map((x) => x.r.id);
    if (openIds.length)
      await sql`insert into search_pings (job_id, indexnow_open_at) select unnest(${openIds}::bigint[]), now()
        on conflict (job_id) do update set indexnow_open_at = now()`;
    if (closedIds.length) await sql`update search_pings set indexnow_closed_at = now() where job_id = any(${closedIds}::bigint[])`;
    s.indexnow.open += openIds.length;
    s.indexnow.closed += closedIds.length;
  }
}

async function google(sql: postgres.Sql, base: string, s: PingSummary) {
  const raw = process.env.GOOGLE_INDEXING_KEY;
  if (!raw) {
    s.google.skipped = "GOOGLE_INDEXING_KEY not set";
    return;
  }
  const key = JSON.parse(raw) as { client_email: string; private_key: string };
  const daily = Number(process.env.GOOGLE_INDEXING_DAILY ?? 200);
  const [{ n }] = await sql<{ n: number }[]>`
    select (count(*) filter (where google_open_at > now() - interval '1 day')
          + count(*) filter (where google_closed_at > now() - interval '1 day'))::int as n from search_pings`;
  // The collector runs 12 times a day; keep some quota for later runs' new jobs.
  let budget = googleBudget(daily - 5, n, Number(process.env.GOOGLE_INDEXING_PER_RUN ?? 40));
  if (!budget) {
    s.google.skipped = "daily quota used";
    return;
  }
  // New jobs only (found in the last 2 days): the backlog of older jobs is left to the sitemap.
  const open = await sql<Row[]>`
    select j.id, j.title, c.name as company from jobs j join companies c on c.id = j.company_id
    left join search_pings p on p.job_id = j.id
    where j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active and p.google_open_at is null
      and j.first_seen_at > now() - interval '2 days'
    order by j.posted_at desc limit ${budget}`;
  budget -= open.length;
  const closed = budget
    ? await sql<Row[]>`
        select j.id, j.title, c.name as company from jobs j join companies c on c.id = j.company_id
        join search_pings p on p.job_id = j.id
        where j.closed_at is not null and p.google_open_at is not null and p.google_closed_at is null
        order by j.closed_at desc limit ${budget}`
    : [];
  if (!open.length && !closed.length) return;

  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: googleAssertion(key) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!tok.ok) {
    s.google.error = `Google sign-in failed (${tok.status}): ${(await tok.text()).slice(0, 200)}`;
    return;
  }
  const { access_token } = (await tok.json()) as { access_token: string };
  const send = async (r: Row, type: "URL_UPDATED" | "URL_DELETED") => {
    const res = await fetch("https://indexing.googleapis.com/v3/urlNotifications:publish", {
      method: "POST",
      headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ url: urlOf(base, r), type }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      // 403 = the service account isn't an Owner in Search Console; 429 = quota. Either way, stop.
      s.google.error = `Google answered ${res.status}: ${(await res.text()).slice(0, 200)}`;
      return false;
    }
    return true;
  };
  for (const r of open) {
    if (!(await send(r, "URL_UPDATED"))) return;
    await sql`insert into search_pings (job_id, google_open_at) values (${r.id}, now())
      on conflict (job_id) do update set google_open_at = now()`;
    s.google.open++;
  }
  for (const r of closed) {
    if (!(await send(r, "URL_DELETED"))) return;
    await sql`update search_pings set google_closed_at = now() where job_id = ${r.id}`;
    s.google.closed++;
  }
}

export async function pingSearchEngines(sql: postgres.Sql, base: string): Promise<PingSummary> {
  const s: PingSummary = { indexnow: { open: 0, closed: 0 }, google: { open: 0, closed: 0 } };
  if (!/^https:\/\//.test(base) || /localhost|vercel\.app/.test(base)) {
    s.indexnow.error = s.google.skipped = `not the public site (${base})`;
    return s;
  }
  await indexNow(sql, base, s).catch((e) => (s.indexnow.error = String(e)));
  await google(sql, base, s).catch((e) => (s.google.error = String(e)));
  return s;
}
