// Runs against a real Postgres: DATABASE_URL=postgres://... npm run test:db
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mapAshby } from "../lib/server/ats/ashby";
import { mapGreenhouse } from "../lib/server/ats/greenhouse";
import type { Posting } from "../lib/server/ats/types";
import { collectCompany, ensureSetup, runCollector } from "../lib/server/collector";
import { db } from "../lib/server/db";
import { getJobsByIds, getStats, searchJobs } from "../lib/server/jobs";
import { emptyFilters } from "../lib/filters";
import { ashbyJobs, greenhouseJobs } from "./fixtures/postings";

const sql = db();
let company: { id: number; slug: string; name: string; ats: "greenhouse"; board: string; open_jobs: number; consecutive_failures: number; last_error: string | null };
const reload = async () => {
  const [c] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error from companies where slug = 'acme-test'`;
  company = c as typeof company;
};
const gh = greenhouseJobs.jobs.map(mapGreenhouse);
const search = (f: Partial<ReturnType<typeof emptyFilters>> = {}, sort: "new" | "pay" = "new") =>
  searchJobs({ filters: { ...emptyFilters(), ...f }, hidden: [], sort, limit: 50, offset: 0 });

before(async () => {
  await sql`drop table if exists company_checks, collect_runs, jobs, companies, locks cascade`;
  await ensureSetup(sql);
  // Only our test company should be collected in this test.
  await sql`update companies set active = false`;
  await sql`insert into companies (slug, name, ats, board, stage, color) values ('acme-test', 'Acme Test', 'greenhouse', 'acme', 'Startup', '#fff')`;
  await reload();
});
after(() => sql.end());

test("first run inserts tech jobs only", async () => {
  const r = await collectCompany(company, null, sql, async () => gh);
  assert.equal(r.ok, true);
  assert.equal(r.feed, 3);
  assert.equal(r.tech, 2);
  assert.equal(r.new, 2);
  const res = await search();
  assert.equal(res.total, 2);
  const j = res.jobs.find((x) => x.title.startsWith("Senior Backend"))!;
  assert.deepEqual(j.pay, [180, 220]);
  assert.equal(j.company.name, "Acme Test");
  assert.ok(j.checkedMinutesAgo <= 1);
  assert.equal(j.summary[0], "Build and run the Go services that move money");
});

test("unchanged second run writes nothing", async () => {
  await reload();
  const r = await collectCompany(company, null, sql, async () => gh);
  assert.equal(r.new, 0);
  assert.equal(r.updated, 0);
  assert.equal(r.closed, 0);
});

test("job missing from feed is closed, and re-opens if it comes back", async () => {
  await reload();
  const r = await collectCompany(company, null, sql, async () => gh.filter((p) => p.atsJobId !== "7003"));
  assert.equal(r.closed, 1);
  assert.equal((await search()).total, 1);
  const [closed] = await sql`select id from jobs where ats_job_id = '7003'`;
  const [cj] = await getJobsByIds([Number(closed.id)]);
  assert.equal(cj.closed, true, "tracker still sees it, marked closed");
  await reload();
  const r2 = await collectCompany(company, null, sql, async () => gh);
  assert.equal(r2.updated, 1);
  assert.equal((await search()).total, 2);
});

test("repost of the same role is hidden as a duplicate", async () => {
  await reload();
  const repost: Posting = { ...gh[0], atsJobId: "7999" };
  const r = await collectCompany(company, null, sql, async () => [...gh, repost]);
  assert.equal(r.new, 1);
  assert.equal((await search()).total, 2);
  const [d] = await sql`select duplicate_of from jobs where ats_job_id = '7999'`;
  assert.ok(d.duplicate_of);
});

test("filters and full-text search", async () => {
  assert.equal((await search({ include: ["Go"] })).total, 1);
  assert.equal((await search({ exclude: ["Go"] })).total, 1);
  assert.equal((await search({ setting: "Remote" })).total, 1);
  assert.equal((await search({ level: "New grad" })).total, 1);
  assert.equal((await search({ minPay: 200 })).total, 1);
  assert.equal((await search({ minPay: 250 })).total, 0);
  assert.equal((await search({ noOnCall: true })).total, 1);
  assert.equal((await search({ families: ["Backend", "Software"] })).total, 2);
  assert.equal((await search({ stages: ["Public"] })).total, 0);
  assert.equal((await search({ q: "payments" })).total, 1);
  assert.equal((await search({ q: "dashboard" })).total, 1);
  assert.equal((await search({ q: "acme test" })).total, 2, "company name");
  assert.equal((await searchJobs({ filters: emptyFilters(), hidden: ["acme-test"], sort: "new", limit: 10, offset: 0 })).total, 0);
  const byPay = await search({}, "pay");
  assert.deepEqual(byPay.jobs[0].pay, [180, 220]);
});

test("a single empty feed doesn't wipe a company; a second one does", async () => {
  await sql`update companies set open_jobs = 10 where slug = 'acme-test'`;
  await reload();
  const r = await collectCompany(company, null, sql, async () => []);
  assert.equal(r.warning, "empty feed");
  assert.equal((await search()).total, 2);
  await reload();
  const r2 = await collectCompany(company, null, sql, async () => []);
  assert.equal(r2.closed, 3);
  assert.equal((await search()).total, 0);
});

test("fetch failures back off and 404s switch the board off", async () => {
  const fail = async () => {
    const { AtsError } = await import("../lib/server/ats/types");
    throw new AtsError("HTTP 404 from boards-api.greenhouse.io", 404);
  };
  for (let i = 0; i < 3; i++) {
    await reload();
    const r = await collectCompany(company, null, sql, fail);
    assert.equal(r.ok, false);
  }
  const [c] = await sql`select active, consecutive_failures from companies where slug = 'acme-test'`;
  assert.equal(c.active, false);
  assert.equal(c.consecutive_failures, 3);
});

test("runCollector uses a lease, logs the run, and stats work", async () => {
  // Re-activate with an Ashby board served from the fixture via a mocked fetch.
  await sql`update companies set active = true, consecutive_failures = 0, last_error = null, last_checked_at = null, ats = 'ashby' where slug = 'acme-test'`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(ashbyJobs), { status: 200 })) as typeof fetch;
  try {
    const [a, b] = await Promise.all([
      runCollector({ trigger: "test", budgetMs: 60_000, only: ["acme-test"] }),
      runCollector({ trigger: "test", budgetMs: 60_000, only: ["acme-test"] }),
    ]);
    const ran = a.skipped ? b : a;
    assert.ok(a.skipped || b.skipped, "one run is skipped by the lease");
    assert.equal(ran.ok, 1);
    assert.equal(ran.jobsNew, 1);
    assert.equal(ran.remaining, 0);
    const [run] = await sql`select * from collect_runs order by id desc limit 1`;
    assert.ok(run.finished_at);
    const stats = await getStats();
    assert.equal(stats.source, "db");
    assert.ok(stats.lastRunAt);
    // Ashby job landed.
    const res = await search({ families: ["Infra / SRE"] });
    assert.equal(res.total, 1);
    assert.equal(res.jobs[0].company.ats, "Ashby");
  } finally {
    globalThis.fetch = realFetch;
  }
});
