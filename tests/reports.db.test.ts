// Runs against a real Postgres: DATABASE_URL=postgres://... npm run test:db
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mapGreenhouse } from "../lib/server/ats/greenhouse";
import { collectCompany, ensureSetup, type CompanyRow } from "../lib/server/collector";
import { db } from "../lib/server/db";
import { searchJobs } from "../lib/server/jobs";
import { createReport, getReportStats, HIDE_AFTER, recheckJob } from "../lib/server/reports";
import { emptyFilters } from "../lib/filters";
import { greenhouseJobs } from "./fixtures/postings";

const sql = db();
const gh = greenhouseJobs.jobs.map(mapGreenhouse);
let company: CompanyRow;
let jobIds: number[] = [];
const openIds = async () =>
  (await searchJobs({ filters: emptyFilters(), hidden: [], sort: "new", limit: 50, offset: 0 })).jobs.map((j) => j.id).sort();

before(async () => {
  await sql`drop table if exists job_reports, company_checks, collect_runs, jobs, companies, locks, board_candidates cascade`;
  await ensureSetup(sql);
  await sql`update companies set active = false`;
  await sql`insert into companies (slug, name, ats, board, stage, color) values ('report-test', 'Report Test', 'greenhouse', 'rt', 'Startup', '#fff')`;
  [company] = await sql<CompanyRow[]>`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where slug = 'report-test'`;
  await collectCompany(company, null, sql, async () => gh);
  jobIds = (await sql<{ id: string }[]>`select id from jobs where company_id = ${company.id} order by id`).map((r) => Number(r.id));
  assert.equal(jobIds.length, 2);
});
after(() => sql.end());

test("a report is stored once per person", async () => {
  const a = await createReport({ jobId: jobIds[0], reason: "fake", note: "  asks for a fee  ", reporter: "p1" }, sql);
  assert.equal(a.status, "received");
  const b = await createReport({ jobId: jobIds[0], reason: "other", note: null, reporter: "p1" }, sql);
  assert.equal(b.status, "duplicate");
  const [r] = await sql`select note from job_reports where reporter = 'p1'`;
  assert.equal(r.note, "asks for a fee");
  assert.equal((await createReport({ jobId: 999999, reason: "fake", note: null, reporter: "p1" }, sql)).status, "not_found");
});

test(`a job reported by ${HIDE_AFTER} people is hidden from search`, async () => {
  assert.deepEqual(await openIds(), jobIds);
  for (let i = 2; i < HIDE_AFTER; i++) {
    assert.equal((await createReport({ jobId: jobIds[0], reason: "not_tech", note: null, reporter: `p${i}` }, sql)).status, "received");
  }
  assert.equal((await createReport({ jobId: jobIds[0], reason: "wrong_details", note: null, reporter: "p-last" }, sql)).status, "hidden");
  assert.deepEqual(await openIds(), [jobIds[1]]);
  // The collector rewriting the job doesn't bring it back.
  await sql`update companies set last_checked_at = null where id = ${company.id}`;
  await collectCompany(company, null, sql, async () => gh, { refresh: true });
  assert.deepEqual(await openIds(), [jobIds[1]]);
});

test("an 'expired' report re-checks the board and closes the job when it's gone", async () => {
  // Board was just fetched: the instant re-check from createReport skips the network.
  await sql`update companies set last_checked_at = now() where id = ${company.id}`;
  const [gone] = await sql<{ ats_job_id: string }[]>`select ats_job_id from jobs where id = ${jobIds[1]}`;
  const out = await createReport({ jobId: jobIds[1], reason: "expired", note: null, reporter: "q1" }, sql);
  assert.equal(out.status, "received");
  assert.equal(await out.recheck, "not_checked");
  // Now a real re-check, with a feed that no longer has the job.
  await sql`update job_reports set outcome = null where job_id = ${jobIds[1]}`;
  await sql`update companies set last_checked_at = now() - interval '1 hour' where id = ${company.id}`;
  const outcome = await recheckJob(sql, jobIds[1], company.id, async () => gh.filter((p) => p.atsJobId !== gone.ats_job_id));
  assert.equal(outcome, "closed");
  const [j] = await sql`select closed_at from jobs where id = ${jobIds[1]}`;
  assert.ok(j.closed_at);
  const [r] = await sql`select outcome from job_reports where job_id = ${jobIds[1]}`;
  assert.equal(r.outcome, "closed");
  // Reporting a closed job just says so.
  assert.equal((await createReport({ jobId: jobIds[1], reason: "expired", note: null, reporter: "q2" }, sql)).status, "closed");
});

test("a recently checked board isn't fetched again", async () => {
  await sql`update jobs set closed_at = null, hidden_at = null where company_id = ${company.id}`;
  await sql`update companies set last_checked_at = now() where id = ${company.id}`;
  let fetched = 0;
  const outcome = await recheckJob(sql, jobIds[1], company.id, async () => {
    fetched++;
    return gh;
  });
  assert.equal(outcome, "not_checked");
  assert.equal(fetched, 0);
});

test("rate limit: 10 reports an hour per person", async () => {
  // Ten earlier reports, each on its own throwaway job.
  for (let i = 0; i < 10; i++) {
    await sql`insert into jobs (company_id, ats_job_id, title, family, level, setting, location, apply_url, posted_at, dedupe_key, content_hash)
              values (${company.id}, ${"rl" + i}, 'x', 'Backend', 'Mid', 'Remote', 'US', 'https://x', now(), ${"rl" + i}, 'h') returning id`
      .then(([j]) => sql`insert into job_reports (job_id, reason, reporter) values (${j.id}, 'other', 'spammer')`);
  }
  assert.equal((await createReport({ jobId: jobIds[1], reason: "fake", note: null, reporter: "spammer" }, sql)).status, "rate_limited");
});

test("status numbers", async () => {
  const s = await getReportStats(sql);
  assert.ok(s.byReason.find((r) => r.reason === "fake"));
  assert.ok(s.recent.length >= 2);
  assert.equal(typeof s.hidden, "number");
});
