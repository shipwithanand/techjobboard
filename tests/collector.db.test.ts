// Runs against a real Postgres: DATABASE_URL=postgres://... npm run test:db
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mapAshby } from "../lib/server/ats/ashby";
import { mapGreenhouse } from "../lib/server/ats/greenhouse";
import type { Posting } from "../lib/server/ats/types";
import { collectCompany, ensureSetup, runCollector } from "../lib/server/collector";
import { addCandidates, runVerifier } from "../lib/server/discovery";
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
const gh = greenhouseJobs.jobs.map((j) => mapGreenhouse(j));
const search = (f: Partial<ReturnType<typeof emptyFilters>> = {}, sort: "new" | "pay" = "new") =>
  searchJobs({ filters: { ...emptyFilters(), ...f }, hidden: [], sort, limit: 50, offset: 0 });

before(async () => {
  await sql`drop table if exists schema_version, company_daily, company_checks, collect_runs, jobs, companies, locks, board_candidates, company_profiles cascade`;
  await ensureSetup(sql);
  // Only our test company should be collected in this test.
  await sql`update companies set active = false`;
  await sql`delete from board_candidates where source = 'seed-list'`;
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
  await sql`update companies set active = true, consecutive_failures = 0, last_error = null, last_checked_at = null, next_check_at = null, ats = 'ashby' where slug = 'acme-test'`;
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

test("tier and next check follow the open job count; failures push the next check out", async () => {
  await sql`update companies set active = true, consecutive_failures = 0, last_error = null, ats = 'greenhouse' where slug = 'acme-test'`;
  await reload();
  await collectCompany(company, null, sql, async () => gh);
  const [c] = await sql`select tier, open_jobs, next_check_at > now() + interval '5 days' - interval '2 hours' and next_check_at < now() + interval '6 days' as weekly from companies where slug = 'acme-test'`;
  assert.equal(c.open_jobs, 2);
  assert.equal(c.tier, "cold", "under 3 tech jobs");
  assert.equal(c.weekly, true);
  const many: Posting[] = Array.from({ length: 21 }, (_, i) => ({ ...gh[0], atsJobId: `h${i}`, title: `Backend Engineer ${i}`, locations: [`City ${i}, CA`] }));
  await reload();
  await collectCompany(company, null, sql, async () => many);
  const [h] = await sql`select tier, next_check_at < now() + interval '2 hours' as soon from companies where slug = 'acme-test'`;
  assert.equal(h.tier, "hot");
  assert.equal(h.soon, true);
});

test("non-US jobs are skipped; visa, clearance and employment type are stored", async () => {
  await reload();
  const posts: Posting[] = [
    { ...gh[0], atsJobId: "us1", title: "Backend Engineer", locations: ["Austin, TX"], html: "<p>We are unable to sponsor visas. Must hold an active Secret clearance.</p>", employmentType: "Full-time" },
    { ...gh[0], atsJobId: "uk1", title: "Backend Engineer", locations: ["London, UK"] },
  ];
  await collectCompany(company, null, sql, async () => posts);
  const rows = await sql`select ats_job_id, visa_sponsorship, clearance_required, employment_type from jobs where company_id = ${company.id} and closed_at is null`;
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ ats_job_id: "us1", visa_sponsorship: "no", clearance_required: true, employment_type: "full_time" }]);
  assert.equal((await search({ visa: "open" })).total, 0, "says no sponsorship");
  assert.equal((await search({ noClearance: true })).total, 0);
  assert.equal((await search({ types: ["full_time"] })).total, 1);
  assert.equal((await search({ types: ["internship"] })).total, 0);
  const [j] = (await search()).jobs;
  assert.deepEqual([j.visa, j.employmentType, j.clearance], ["no", "full_time", true]);
});

test("experience filter groups by minimum years; unstated jobs kept unless the title rules them out", async () => {
  await reload();
  const posts: Posting[] = [
    { ...gh[0], atsJobId: "y1", title: "Backend Engineer", locations: ["Austin, TX"], html: "<p>You have 1+ years of experience with Go.</p>" },
    { ...gh[0], atsJobId: "y2", title: "Backend Engineer", locations: ["Denver, CO"], html: "<p>3-5 years of professional software experience.</p>" },
    { ...gh[0], atsJobId: "y3", title: "Backend Engineer", locations: ["Boston, MA"], html: "<p>10+ years of experience building APIs.</p>" },
    { ...gh[0], atsJobId: "y4", title: "Backend Engineer", locations: ["Seattle, WA"], html: "<p>Build APIs.</p>" },
    { ...gh[0], atsJobId: "y5", title: "Staff Backend Engineer", locations: ["Miami, FL"], html: "<p>Build APIs.</p>" },
  ];
  // Different cities so they are not folded together as duplicates.
  await collectCompany(company, null, sql, async () => posts);
  const ids = async (f: Parameters<typeof search>[0]) => (await search(f)).jobs.map((j) => j.title + "|" + j.yoe).sort();
  assert.deepEqual(await ids({ yoe: ["0-1"] }), ["Backend Engineer|", "Backend Engineer|1+ yrs"]);
  assert.deepEqual(await ids({ yoe: ["0-1"], yoeStated: true }), ["Backend Engineer|1+ yrs"]);
  assert.deepEqual(await ids({ yoe: ["2-4"] }), ["Backend Engineer|", "Backend Engineer|3–5 yrs"]);
  assert.deepEqual(await ids({ yoe: ["8+"] }), ["Backend Engineer|", "Backend Engineer|10+ yrs", "Staff Backend Engineer|"]);
  assert.equal((await search({ yoe: ["0-1", "2-4", "5-7", "8+"] })).total, 5);
  // A saved alert with junk in it is ignored rather than breaking the query.
  assert.equal((await search({ yoe: ["junk" as never] })).total, 5);
  // "Quoted" text must be in the title as whole words.
  assert.deepEqual((await search({ q: '"staff backend"' })).jobs.map((j) => j.title), ["Staff Backend Engineer"]);
  assert.equal((await search({ q: '"backend engineer"' })).total, 5);
  assert.equal((await search({ q: '"backend eng"' })).total, 0);
});

test("a repost keeps its first posted date; closed jobs are purged after 14 days", async () => {
  await reload();
  const [old] = await sql`select dedupe_key, posted_at from jobs where ats_job_id = 'h1'`;
  assert.ok(old, "h1 was closed by the last test");
  await sql`update jobs set posted_at = now() - interval '9 days' where ats_job_id = 'h1'`;
  const repost: Posting = { ...gh[0], atsJobId: "h1-again", title: "Backend Engineer 1", locations: ["City 1, CA"], postedAt: new Date() };
  await collectCompany(company, null, sql, async () => [repost]);
  const [n] = await sql`select posted_at < now() - interval '8 days' as kept from jobs where ats_job_id = 'h1-again'`;
  assert.equal(n.kept, true);
  // The trust line counts the repost.
  const [r] = await sql`select id from jobs where ats_job_id = 'h1-again'`;
  const [shown] = await getJobsByIds([Number(r.id)]);
  assert.equal(shown?.reposts, 1);
  // Same role open as two reqs at once: req churn, not a repost. No count, no pulled-back date.
  const twin: Posting = { ...repost, atsJobId: "h1-twin", postedAt: new Date() };
  await collectCompany(company, null, sql, async () => [repost, twin]);
  const [t] = await sql`select posted_at > now() - interval '1 day' as fresh, id from jobs where ats_job_id = 'h1-twin'`;
  assert.equal(t.fresh, true);
  const [again] = await getJobsByIds([Number(r.id)]);
  assert.equal(again?.reposts, 0);
  // An old req that closed long before this one appeared is not a repost either.
  await collectCompany(company, null, sql, async () => [repost]);
  await sql`update jobs set closed_at = now() - interval '5 days' where ats_job_id = 'h1-twin'`;
  await sql`update jobs set first_seen_at = now() - interval '10 days' where ats_job_id = 'h1-twin'`;
  await sql`update jobs set closed_at = now() - interval '6 days' where ats_job_id = 'h1'`;
  const [later] = await getJobsByIds([Number(r.id)]);
  assert.equal(later?.reposts, 0);
  await sql`update jobs set closed_at = now() - interval '15 days' where ats_job_id = 'h2'`;
  await runCollector({ trigger: "test", budgetMs: 40_000, only: ["nobody"] });
  const [gone] = await sql`select count(*)::int as n from jobs where ats_job_id = 'h2'`;
  assert.equal(gone.n, 0);
});

test("verifier promotes boards with 3+ US tech jobs and parks the rest", async () => {
  const added = await addCandidates(sql, [
    { ats: "greenhouse", board: "bigco", name: "Big Co" },
    { ats: "lever", board: "smallco" },
    { ats: "ashby", board: "gone-co" },
    { ats: "greenhouse", board: "acme" }, // already a company
  ], "test");
  assert.equal(added, 4);
  assert.equal(await addCandidates(sql, [{ ats: "greenhouse", board: "BigCo" }], "test"), 0, "dedupe ignores case");
  const { AtsError } = await import("../lib/server/ats/types");
  const three: Posting[] = ["a", "b", "c"].map((id) => ({ ...gh[0], atsJobId: id, title: `Software Engineer ${id}`, locations: ["Seattle, WA"] }));
  const s = await runVerifier({
    sql,
    budgetMs: 60_000,
    fetcher: async (_ats, board) => {
      if (board === "bigco") return three;
      if (board === "smallco") return three.slice(0, 2);
      throw new AtsError("HTTP 404", 404);
    },
  });
  assert.deepEqual(s.promoted, ["big-co"]);
  assert.equal(s.fewJobs, 1);
  assert.equal(s.dead, 1);
  const st = Object.fromEntries((await sql`select board, status from board_candidates`).map((r) => [r.board, r.status]));
  assert.deepEqual(st, { bigco: "live", smallco: "few_jobs", "gone-co": "dead", acme: "live" });
  const [co] = await sql`select c.name, c.source, c.open_jobs, c.tier from companies c where slug = 'big-co'`;
  assert.deepEqual({ ...co }, { name: "Big Co", source: "discovered", open_jobs: 3, tier: "warm" });
  const again = await runVerifier({ sql, budgetMs: 60_000, fetcher: async () => three });
  assert.equal(again.checked, 0, "nothing due until the retry date");
});

test("discovered companies need software to be a real share of their jobs", async () => {
  await addCandidates(sql, [{ ats: "greenhouse", board: "buildco", name: "Build Co" }, { ats: "greenhouse", board: "carco", name: "Car Co" }], "test");
  const sw = (n: number, p: string): Posting[] => Array.from({ length: n }, (_, i) => ({ ...gh[0], atsJobId: `${p}sw${i}`, title: `Software Engineer ${i}`, locations: ["Austin, TX"] }));
  const other = (n: number, p: string): Posting[] => Array.from({ length: n }, (_, i) => ({ ...gh[0], atsJobId: `${p}o${i}`, title: `Site Superintendent ${i}`, locations: ["Austin, TX"] }));
  const feeds: Record<string, Posting[]> = { buildco: [...sw(4, "b"), ...other(96, "b")], carco: [...sw(12, "c"), ...other(188, "c")] };
  const s = await runVerifier({ sql, budgetMs: 60_000, fetcher: async (_a, board) => feeds[board] });
  assert.deepEqual(s.promoted, ["car-co"], "4 of 100 is not a tech employer; 12 of 200 is");
  const [car] = await sql`select id, strict_titles, active from companies where slug = 'car-co'`;
  assert.deepEqual({ strict: car.strict_titles, active: car.active }, { strict: true, active: true }, "under 25% software: strict titles");

  // Later the software share drops: the company is switched off and parked for a recheck.
  const [co] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where id = ${car.id}`;
  const r = await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => [...sw(2, "c"), ...other(188, "c")]);
  assert.match(r.warning ?? "", /not a tech employer/);
  const [after] = await sql`select active from companies where id = ${car.id}`;
  assert.equal(after.active, false);
  const [cand] = await sql`select status from board_candidates where board = 'carco'`;
  assert.equal(cand.status, "few_jobs");

  // And comes back when it qualifies again.
  await sql`update board_candidates set next_check_at = now() - interval '1 minute' where board = 'carco'`;
  const back = await runVerifier({ sql, budgetMs: 60_000, fetcher: async (_a, board) => (board === "carco" ? feeds.carco : []) });
  assert.ok(back.promoted.includes("car-co"));
  const [on] = await sql`select active from companies where id = ${car.id}`;
  assert.equal(on.active, true);
});

test("an engineering firm whose titles are mostly plain Engineer goes strict, and its civil roles close", async () => {
  // Live discovered company (as AECOM was before Dec 14): not strict, civil titles that passed the old rules.
  const [co0] = await sql`insert into companies (slug, name, ats, board, stage, color, source) values ('eng-firm', 'Eng Firm', 'greenhouse', 'engfirm', 'Public', '#fff', 'discovered') returning id`;
  const titles = ["Project Engineer", "Lead Engineer", "Engineer Diver", "Senior Owner's Engineer", "Engineer III", "Staff Engineer"];
  const civil: Posting[] = titles.flatMap((t, k) => Array.from({ length: 4 }, (_, i) => ({ ...gh[0], atsJobId: `e${k}-${i}`, title: t, locations: ["Austin, TX"] })));
  const swJobs: Posting[] = [0, 1, 2, 3].map((i) => ({ ...gh[0], atsJobId: `esw${i}`, title: "Software Developer", locations: ["Austin, TX"] }));
  const [co] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where id = ${co0.id}`;
  const r = await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => [...civil, ...swJobs]);
  assert.match(r.warning ?? "", /mostly non-software titles/, JSON.stringify(r));
  const [after] = await sql`select strict_titles, open_jobs, active from companies where id = ${co0.id}`;
  assert.deepEqual({ ...after }, { strict_titles: true, open_jobs: 1, active: true }, "civil roles closed; the 4 software copies are one role (reposts)");
});

test("a staffing feed (jobs posted for clients) is switched off", async () => {
  const [co0] = await sql`insert into companies (slug, name, ats, board, stage, color, source) values ('staff-co', 'Staff Co', 'greenhouse', 'staffco', 'Startup', '#fff', 'discovered') returning id`;
  const feed: Posting[] = Array.from({ length: 12 }, (_, i) => ({ ...gh[0], atsJobId: `st${i}`, title: `Software Engineer ${i}`, locations: ["Austin, TX"], html: "<p>This position is listed on behalf of a partner company.</p>" }));
  const [co] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where id = ${co0.id}`;
  const r = await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => feed);
  assert.match(r.warning ?? "", /staffing or aggregator/);
  const [after] = await sql`select active from companies where id = ${co0.id}`;
  assert.equal(after.active, false);
});

test("rate-limited candidates are retried later without a strike", async () => {
  await addCandidates(sql, [{ ats: "greenhouse", board: "busyco" }], "test");
  const { AtsError } = await import("../lib/server/ats/types");
  const s = await runVerifier({ sql, budgetMs: 60_000, fetcher: async () => { throw new AtsError("HTTP 429 from boards-api.greenhouse.io", 429); } });
  assert.equal(s.rateLimited, 1);
  const [c] = await sql`select status, attempts, next_check_at > now() + interval '1 hour' as later from board_candidates where board = 'busyco'`;
  assert.deepEqual({ ...c }, { status: "error", attempts: 0, later: true });
});

test("Workday: jobs we hold are kept without re-reading, unseen ones close", async () => {
  await sql`insert into companies (slug, name, ats, board, color) values ('wd-test', 'WD Test', 'workday', 'wdtest.wd1/External', '#fff')`;
  const [co] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where slug = 'wd-test'`;
  const job = (id: string, title = `Software Engineer ${id}`): Posting => ({ ...gh[0], atsJobId: id, title, locations: ["Austin, TX"], html: "<p>Python and Go.</p>" });
  const first = await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => [job("R1"), job("R2"), job("R3")]);
  assert.equal(first.new, 3);
  let seen: Set<string> | undefined;
  const r = await collectCompany({ ...co, open_jobs: 3 } as Parameters<typeof collectCompany>[0], null, sql, async (_b, ctx) => {
    seen = ctx?.known;
    // R1 still listed (not re-read), R2 gone, R4 new; the feed had 50 postings in all.
    return Object.assign([{ ...job("R1"), html: "", unchanged: true }, job("R4")], { feedSize: 50 });
  });
  assert.deepEqual([...(seen ?? [])].sort(), ["R1", "R2", "R3"]);
  assert.deepEqual({ feed: r.feed, tech: r.tech, new: r.new, updated: r.updated, closed: r.closed }, { feed: 50, tech: 2, new: 1, updated: 0, closed: 2 });
  const rows = await sql`select ats_job_id, closed_at is null as open, description from jobs where company_id = ${co.id} order by ats_job_id`;
  assert.deepEqual(rows.map((x) => [x.ats_job_id, x.open]), [["R1", true], ["R2", false], ["R3", false], ["R4", true]]);
  assert.match(rows[0].description, /Python/, "R1 kept its stored description");

  // A job held as unchanged whose list title no longer passes the rules (here: the company went strict) closes.
  await collectCompany({ ...co, open_jobs: 2 } as Parameters<typeof collectCompany>[0], null, sql, async () =>
    [{ ...job("R1"), html: "", unchanged: true }, { ...job("R4"), html: "", unchanged: true }, job("R5", "Project Engineer")]);
  const strict = await collectCompany({ ...co, strict_titles: true, open_jobs: 3 } as Parameters<typeof collectCompany>[0], null, sql, async () =>
    [{ ...job("R1"), html: "", unchanged: true }, { ...job("R4"), html: "", unchanged: true }, { ...job("R5", "Project Engineer"), html: "", unchanged: true }]);
  assert.equal(strict.closed, 1);
  const [r5] = await sql`select closed_at is null as open from jobs where company_id = ${co.id} and ats_job_id = 'R5'`;
  assert.equal(r5.open, false);
});

test("a 429 is not the board's fault: no strike, retried in a few hours", async () => {
  const { AtsError } = await import("../lib/server/ats/types");
  await sql`insert into companies (slug, name, ats, board, color, consecutive_failures) values ('wd-busy', 'WD Busy', 'workday', 'busy.wd1/External', '#fff', 1)`;
  const [co] = await sql`select id, slug, name, ats, board, open_jobs, consecutive_failures, last_error, strict_titles, domain, source from companies where slug = 'wd-busy'`;
  const r = await collectCompany(co as Parameters<typeof collectCompany>[0], null, sql, async () => { throw new AtsError("HTTP 429 from busy.wd1.myworkdayjobs.com", 429); });
  assert.equal(r.ok, false);
  const [after] = await sql`select consecutive_failures, active, next_check_at > now() + interval '2 hours' as later from companies where id = ${co.id}`;
  assert.deepEqual({ ...after }, { consecutive_failures: 1, active: true, later: true });
});

test("company pages: list, page and daily snapshot", async () => {
  const { listCompanies, getCompanyPage, sitemapCompanies } = await import("../lib/server/company-pages");
  const { snapshotCompanies } = await import("../lib/server/collector");
  await snapshotCompanies(sql);
  await snapshotCompanies(sql); // same day: updates, no duplicate
  const [snap] = await sql`select count(*)::int as n, max(open_jobs)::int as open from company_daily where company_id = ${company.id}`;
  assert.equal(snap.n, 1);
  const list = await listCompanies();
  const acme = list.find((c) => c.slug === "acme-test")!;
  assert.ok(acme);
  assert.equal(acme.open, snap.open);
  const page = await getCompanyPage("acme-test");
  assert.ok(page);
  assert.equal(page!.jobs.length, acme.open);
  assert.equal(page!.stats.open, acme.open);
  assert.equal(page!.trend, null);
  assert.equal(await getCompanyPage("no-such-company"), null);
  assert.equal(await getCompanyPage("Bad Slug!"), null);
  assert.ok((await sitemapCompanies()).some((c) => c.slug === "acme-test"));
  assert.equal((await search({ companies: ["acme-test"] })).total, acme.open);
  assert.equal((await search({ companies: ["not-a-company"] })).total, 0);
  // Alerts saved before the company filter existed have no companies key.
  const { companies: _c, ...old } = emptyFilters();
  assert.equal((await searchJobs({ filters: old as ReturnType<typeof emptyFilters>, hidden: [], sort: "new", limit: 5, offset: 0 })).total, (await search()).total);
});

test("company profiles: read back for the page, stale news hidden, similar companies", async () => {
  const { getCompanyProfile, similarCompanies } = await import("../lib/server/company-profiles");
  const { getCompanyPage } = await import("../lib/server/company-pages");
  const page = await getCompanyPage("acme-test");
  assert.equal(page!.companyId, company.id);
  assert.equal(await getCompanyProfile(company.id), null);
  // A failed read (no about) is not a profile: the page keeps its old look.
  await sql`insert into company_profiles (company_id, failures, last_error) values (${company.id}, 1, 'nothing to read')`;
  assert.equal(await getCompanyProfile(company.id), null);
  const fresh = { title: "Acme ships a new thing", source: "example.com", url: "https://example.com/a", date: new Date().toISOString(), topic: "Product" };
  const old = { ...fresh, url: "https://example.com/old", date: new Date(Date.now() - 90 * 86_400_000).toISOString() };
  await sql`update company_profiles set about = 'Acme makes test software for testing.', tagline = 'Test software', category = 'Developer tools',
    known_for = ${["Testing"]}, sources = ${["acme.test"]}, read_at = now(), news = ${sql.json([fresh, old] as never)},
    news_themes = ${sql.json([{ kind: "Launched", line: "A new thing" }] as never)}, news_checked_at = now() where company_id = ${company.id}`;
  const p = await getCompanyProfile(company.id);
  assert.equal(p!.about, "Acme makes test software for testing.");
  assert.equal(p!.category, "Developer tools");
  assert.deepEqual(p!.news.map((x) => x.url), ["https://example.com/a"]);
  assert.equal(p!.themes.length, 1);
  assert.equal((await similarCompanies(company.id, "Developer tools")).length, 0);
  await sql`delete from company_profiles where company_id = ${company.id}`;
});

test("a rate-limited ATS backs off, then is left for the next run; other ATSs keep going", async () => {
  await addCandidates(sql, ["gh1", "gh2", "gh3", "gh4", "gh5", "gh6"].map((b) => ({ ats: "greenhouse" as const, board: b, name: b })), "test");
  await addCandidates(sql, [{ ats: "lever", board: "leverco", name: "Lever Co" }, { ats: "rippling", board: "RipCo", name: "Rip Co" }], "test");
  const { AtsError } = await import("../lib/server/ats/types");
  const jobs = (n: number): Posting[] => Array.from({ length: n }, (_, i) => ({ ...gh[0], atsJobId: `lv${i}`, title: `Software Engineer ${i}`, locations: ["Denver, CO"] }));
  const calls: string[] = [];
  const s = await runVerifier({
    sql,
    budgetMs: 60_000,
    gaps: { greenhouse: 0, lever: 0, rippling: 0 },
    backoffMs: 20,
    fetcher: async (ats, board) => {
      calls.push(board);
      if (ats === "greenhouse") throw new AtsError("HTTP 429 from boards-api.greenhouse.io", 429);
      // Rippling's list reader drops non-tech postings and says how big the feed was.
      if (ats === "rippling") return Object.assign(jobs(3), { feedSize: 100 });
      return jobs(12);
    },
  });
  assert.deepEqual(s.paused, ["greenhouse"]);
  assert.equal(s.rateLimited, 4);
  assert.equal(calls.filter((b) => b.startsWith("gh")).length, 4, "stops calling Greenhouse after 4 429s in a row");
  assert.ok(s.promoted.includes("lever-co"));
  const rows = await sql<{ board: string; status: string; feed_jobs: number | null }[]>`select board, status, feed_jobs from board_candidates where board like 'gh%' or board = 'RipCo'`;
  assert.equal(rows.filter((r) => r.board.startsWith("gh") && r.status === "error").length, 4);
  assert.equal(rows.filter((r) => r.board.startsWith("gh") && r.status === "new").length, 2, "the rest wait untouched");
  const rip = rows.find((r) => r.board === "RipCo");
  assert.deepEqual([rip?.status, rip?.feed_jobs], ["few_jobs", 100], "3 of 100 is judged on the whole feed");
});

test("verifier: a slow board times out without holding up the rest; list-only systems are read by the collector", async () => {
  await addCandidates(sql, [{ ats: "lever", board: "slowco", name: "Slow Co" }, ...["fast1", "fast2", "fast3"].map((b) => ({ ats: "lever" as const, board: b, name: b })), { ats: "bamboohr", board: "bamboo-co", name: "Bamboo Co" }, { ats: "careersite", board: "careers.site-co.com", name: "Site Co" }], "test");
  const jobs = (p: string): Posting[] => Array.from({ length: 12 }, (_, i) => ({ ...gh[0], atsJobId: `${p}${i}`, title: `Software Engineer ${i}`, locations: ["Austin, TX"] }));
  const done: string[] = [];
  const t0 = Date.now();
  const s = await runVerifier({
    sql,
    budgetMs: 60_000,
    gaps: { lever: 0, bamboohr: 0, careersite: 0 },
    boardTimeoutMs: 300,
    fetcher: async (_a, board) => {
      if (board === "slowco") await new Promise((r) => setTimeout(r, 2_000));
      done.push(board);
      return jobs(board);
    },
  });
  assert.ok(Date.now() - t0 < 1_900, "the run does not wait for the slow board");
  assert.ok(["fast1", "fast2", "fast3", "bamboo-co"].every((b) => done.includes(b)));
  assert.equal(s.byAts?.lever.timeouts, 1);
  const [slow] = await sql`select status, last_error from board_candidates where board = 'slowco'`;
  assert.deepEqual([slow.status, slow.last_error], ["error", "timed out after 0 s"]);
  const [bb] = await sql`select open_jobs, next_check_at from companies where board = 'bamboo-co'`;
  assert.deepEqual({ ...bb }, { open_jobs: 0, next_check_at: null }, "promoted, first read left to the collector");
  assert.equal(s.byAts?.bamboohr.live, 1);
  const [site] = await sql`select ats, domain is null as no_domain, next_check_at from companies where board = 'careers.site-co.com'`;
  assert.deepEqual({ ...site }, { ats: "careersite", no_domain: true, next_check_at: null }, "career sites go live the same way");
});

test("verifier: a board that throws inside the check is recorded, and the run goes on", async () => {
  await addCandidates(sql, ["boom1", "ok1", "boom2", "ok2", "ok3"].map((b) => ({ ats: "lever" as const, board: b, name: b })), "test");
  const jobs: Posting[] = Array.from({ length: 12 }, (_, i) => ({ ...gh[0], atsJobId: `ok${i}`, title: `Software Engineer ${i}`, locations: ["Boston, MA"] }));
  const s = await runVerifier({
    sql,
    budgetMs: 60_000,
    gaps: { lever: 0 },
    // A broken posting makes normalize throw after the fetch succeeded.
    fetcher: async (_a, board) => (board.startsWith("boom") ? [undefined as unknown as Posting] : jobs.map((j) => ({ ...j, atsJobId: `${board}-${j.atsJobId}` }))),
  });
  assert.equal(s.errors, 2);
  assert.deepEqual(s.promoted.filter((x) => x.startsWith("ok")).sort(), ["ok1", "ok2", "ok3"]);
  const rows = await sql`select board, status, last_error from board_candidates where board like 'boom%' order by board`;
  assert.deepEqual(rows.map((r) => r.status), ["error", "error"]);
  assert.match(rows[0].last_error, /^internal:/);
});

test("schema runs once, then is skipped while the version matches", async () => {
  const { applySchema } = await import("../lib/server/db");
  const [before] = await sql`select applied_at from schema_version where id = 1`;
  assert.ok(before, "version recorded after first setup");
  // Hold a lock on jobs; a real ALTER would now wait and time out. A skip must return at once.
  await sql.begin(async (tx) => {
    await tx`lock table jobs in access share mode`;
    await applySchema(sql, "1s");
  });
  const [after] = await sql`select applied_at from schema_version where id = 1`;
  assert.equal(String(after.applied_at), String(before.applied_at));
});

test("AI tech check deletes non-tech jobs and the collector keeps them out until they change", async () => {
  const { applyTechCheck } = await import("../lib/server/ai-jobs");
  const old = process.env.AI_TECH_CHECK;
  process.env.AI_TECH_CHECK = "1";
  try {
    await reload();
    await sql`update jobs set closed_at = null where company_id = ${company.id}`;
    await collectCompany(company, null, sql, async () => gh);
    const open = await sql<{ id: string; ats_job_id: string; content_hash: string }[]>`
      select id, ats_job_id, content_hash from jobs where company_id = ${company.id} and closed_at is null and duplicate_of is null order by id`;
    assert.ok(open.length >= 2);
    const [bad, good] = open;
    await sql`delete from job_ai where job_id in ${sql([bad.id, good.id])}`;
    await sql`insert into job_ai (job_id, content_hash, version, model, role_type) values
      (${bad.id}, ${bad.content_hash}, 2, 't', 'hardware'), (${good.id}, ${good.content_hash}, 2, 't', 'software')`;

    assert.ok((await applyTechCheck(true, ["software"])) >= 1);
    assert.equal((await sql`select 1 from jobs where id = ${bad.id}`).length, 0);
    assert.equal((await sql`select 1 from jobs where id = ${good.id}`).length, 1);
    const [skip] = await sql`select role_type from skipped_jobs where company_id = ${company.id} and ats_job_id = ${bad.ats_job_id}`;
    assert.equal(skip.role_type, "hardware");

    // Next collection: still skipped, not re-inserted.
    await reload();
    const r = await collectCompany(company, null, sql, async () => gh);
    assert.equal(r.skipped, 1);
    assert.equal(r.new, 0);

    // The site collects without the variable: records still count. Set to 0, they don't.
    delete process.env.AI_TECH_CHECK;
    await reload();
    assert.equal((await collectCompany(company, null, sql, async () => gh)).skipped, 1);
    process.env.AI_TECH_CHECK = "1";

    // A record for a job we list, read later as tech with the same text: the job stays.
    await sql`insert into skipped_jobs (company_id, ats_job_id, content_hash, role_type, title)
      values (${company.id}, ${good.ats_job_id}, ${good.content_hash}, 'hardware', 'x')`;
    await reload();
    await collectCompany(company, null, sql, async () => gh);
    assert.equal((await sql`select 1 from jobs where id = ${good.id} and closed_at is null`).length, 1);
    await sql`delete from skipped_jobs where ats_job_id = ${good.ats_job_id}`;

    // Hardware added to the kinds we list: it comes back as new.
    process.env.AI_TECH_KEEP = "software,hardware";
    await reload();
    const r2 = await collectCompany(company, null, sql, async () => gh);
    assert.equal(r2.new, 1);
    delete process.env.AI_TECH_KEEP;

    // Posting gone from the feed: its skip record is dropped.
    await sql`delete from jobs where company_id = ${company.id} and ats_job_id = ${bad.ats_job_id}`;
    await reload();
    await collectCompany(company, null, sql, async () => gh.filter((p) => p.atsJobId !== bad.ats_job_id));
    assert.equal((await sql`select 1 from skipped_jobs where ats_job_id = ${bad.ats_job_id}`).length, 0);
  } finally {
    process.env.AI_TECH_CHECK = old;
    if (old === undefined) delete process.env.AI_TECH_CHECK;
  }
});

test("two boards of one employer (same jobs, same name): the smaller is switched off, the tidy name kept", async () => {
  const { mergeSameEmployer } = await import("../lib/server/collector");
  await sql`insert into companies (slug, name, ats, board, color) values ('atoms', 'Atoms', 'greenhouse', 'atoms', '#fff'), ('atoms-careers-page', 'ATOMS Careers page', 'greenhouse', 'cssmerge', '#fff'), ('atlas-x', 'Atlas', 'greenhouse', 'atlasx', '#fff')`;
  const rows = await sql<Parameters<typeof collectCompany>[0][]>`select * from companies where slug in ('atoms', 'atoms-careers-page', 'atlas-x') order by id`;
  const [small, big, other] = rows;
  // Different job ids on each board, same titles and places.
  const [kept] = await sql`select ats_job_id from jobs where company_id = ${company.id} and closed_at is null limit 1`;
  const base = gh.find((p) => p.atsJobId === kept.ats_job_id)!;
  const titles = ["Software Engineer", "Senior Software Engineer", "Backend Engineer", "Frontend Engineer", "Data Engineer", "Staff Software Engineer"];
  const tag = (s: string) => titles.map((t, i) => ({ ...base, atsJobId: `${s}-${i}`, title: t }));
  await collectCompany(small, null, sql, async () => tag("a"));
  await collectCompany(other, null, sql, async () => tag("x"));
  const r = await collectCompany(big, null, sql, async () => [...tag("c"), { ...tag("c")[0], atsJobId: "c-extra", title: "Platform Engineer, Extra" }]);
  const tech = (await sql`select count(*)::int as n from jobs where company_id = ${small.id} and closed_at is null and duplicate_of is null`)[0].n;
  assert.equal(tech, 6);
  assert.match(r.warning ?? "", /atoms switched off/);
  const after = await sql`select slug, name, active from companies where slug in ('atoms', 'atoms-careers-page', 'atlas-x') order by slug`;
  assert.deepEqual(after.map((c) => [c.slug, c.name, c.active]), [["atlas-x", "Atlas", true], ["atoms", "Atoms", false], ["atoms-careers-page", "Atoms", true]]);
  // A different name with the same jobs is left alone.
  assert.equal(await mergeSameEmployer(sql, other), null);
  await sql`update companies set active = false where slug in ('atoms', 'atoms-careers-page', 'atlas-x')`;
});
