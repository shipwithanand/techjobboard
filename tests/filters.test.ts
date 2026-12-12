import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyFilters, fitsYoe, levelsForYoe, matches, yoeMin } from "../lib/filters";
import { SAMPLE } from "../lib/sample-data";
import { fromSearchParams, toSearchParams } from "../lib/search-params";
import { searchFromUrl } from "../lib/search-url";

test("yoeMin reads the minimum from a label", () => {
  assert.equal(yoeMin("3–5 yrs"), 3);
  assert.equal(yoeMin("10+ yrs"), 10);
  assert.equal(yoeMin(""), null);
});

test("jobs are grouped by the minimum years they ask for", () => {
  const job = (yoe: string, level = "Mid" as const) => ({ yoe, level });
  assert.equal(fitsYoe(job("0–1 yrs"), ["0-1"]), true);
  assert.equal(fitsYoe(job("1+ yrs"), ["0-1"]), true);
  assert.equal(fitsYoe(job("3–5 yrs"), ["2-4"]), true);
  assert.equal(fitsYoe(job("3–5 yrs"), ["5-7"]), false);
  assert.equal(fitsYoe(job("5+ yrs"), ["5-7"]), true);
  assert.equal(fitsYoe(job("12+ yrs"), ["8+"]), true);
  assert.equal(fitsYoe(job("8+ yrs"), ["0-1", "2-4"]), false);
  assert.equal(fitsYoe(job("8+ yrs"), []), true, "no filter");
});

test("jobs that don't say are kept unless the title rules them out", () => {
  assert.equal(fitsYoe({ yoe: "", level: "Mid" }, ["0-1"]), true);
  assert.equal(fitsYoe({ yoe: "", level: "Staff+" }, ["0-1"]), false);
  assert.equal(fitsYoe({ yoe: "", level: "Senior" }, ["0-1", "2-4"]), false);
  assert.equal(fitsYoe({ yoe: "", level: "Senior" }, ["8+"]), true);
  assert.equal(fitsYoe({ yoe: "", level: "New grad" }, ["0-1"]), true);
  assert.equal(fitsYoe({ yoe: "", level: "Mid" }, ["0-1"], true), false, "strict");
  assert.deepEqual(levelsForYoe(["0-1"]), ["Intern", "New grad", "Mid"]);
});

test("sample search honours the experience filter", () => {
  const got = SAMPLE.filter((j) => matches(j, { ...emptyFilters(), yoe: ["0-1"] }));
  assert.ok(got.length > 0);
  assert.ok(got.every((j) => !/^[2-9]|^\d\d/.test(j.yoe)), "no job asking 2+ years");
});

test("experience survives the URL round trip", () => {
  const f = { ...emptyFilters(), yoe: ["8+", "0-1"] as const, yoeStated: true };
  const p = toSearchParams({ ...f, yoe: [...f.yoe] }, [], "new", 30);
  assert.equal(p.get("exp"), "0-1,8+");
  const back = fromSearchParams(new URLSearchParams(p.toString())).filters;
  assert.deepEqual(back.yoe, ["0-1", "8+"]);
  assert.equal(back.yoeStated, true);
  // Hand-typed: "+" becomes a space; junk is dropped.
  assert.deepEqual(searchFromUrl(new URLSearchParams("exp=8+,abc,2-4"))?.filters.yoe, ["8+", "2-4"]);
});

test("quoted text is an exact title phrase; the rest is still parsed", async () => {
  const { parseQuery, splitQuery, titleHasPhrase } = await import("../lib/filters");
  assert.deepEqual(splitQuery('"Backend Engineer" remote'), { phrases: ["Backend Engineer"], words: "remote" });
  assert.deepEqual(splitQuery("“Data  Engineer”"), { phrases: ["Data Engineer"], words: "" });
  const p = parseQuery('"Backend Engineer" remote');
  assert.equal(p.rest, '"Backend Engineer"');
  assert.equal(p.setting, "Remote");
  assert.deepEqual(p.families, []); // "backend" inside quotes is not turned into a filter
  assert.equal(titleHasPhrase("Senior Backend Engineer, Payments", "backend engineer"), true);
  assert.equal(titleHasPhrase("Backend Platform Engineer", "backend engineer"), false);
  assert.equal(titleHasPhrase("JavaScript Engineer", "java"), false);
  assert.equal(titleHasPhrase("C++ Engineer", "c++"), true);
  const titles = SAMPLE.filter((j) => matches(j, { ...emptyFilters(), q: '"backend engineer"' })).map((j) => j.title);
  assert.ok(titles.length > 0 && titles.every((t) => /backend engineer/i.test(t)), titles.join(", "));
});

test("company filter: in the address, in matches(), and in the alert name", async () => {
  const { fromSearchParams, toSearchParams } = await import("../lib/search-params");
  const { searchFromUrl } = await import("../lib/search-url");
  const { describeFilters, emptyFilters: empty, matches: fits } = await import("../lib/filters");
  const { SAMPLE } = await import("../lib/sample-data");
  const f = { ...empty(), companies: ["scale-ai"], level: "Senior" as const };
  const p = toSearchParams(f, [], "new", 20);
  assert.equal(p.get("company"), "scale-ai");
  assert.deepEqual(fromSearchParams(p).filters.companies, ["scale-ai"]);
  // Junk slugs are dropped; a company-only link counts as a search.
  assert.deepEqual(fromSearchParams(new URLSearchParams("company=Stripe,bad slug!")).filters.companies, ["stripe"]);
  assert.deepEqual(searchFromUrl(new URLSearchParams("company=stripe"))?.filters.companies, ["stripe"]);
  assert.equal(describeFilters(f), "Scale Ai · Senior");
  const job = SAMPLE[0];
  assert.equal(fits(job, { ...empty(), companies: [job.companyId] }), true);
  assert.equal(fits(job, { ...empty(), companies: ["someone-else"] }), false);
});

test("job titles in a search are matched as titles, not the broad Software group", async () => {
  const { parseQuery, titleHasPhrase, phraseLabel } = await import("../lib/filters");
  const swe = parseQuery("software engineer");
  assert.deepEqual(swe.families, []);
  assert.equal(swe.rest, '"software engineer"');
  assert.equal(phraseLabel("software engineer"), "Software engineer titles");
  for (const t of ["Senior Software Engineer II", "Software Developer", "Software Development Engineer, Ads", "SDE II", "Software Engineering Intern - Summer 2027", "Staff Engineer (SWE)"])
    assert.equal(titleHasPhrase(t, "software engineer"), true, t);
  for (const t of ["DSP Engineer (Starshield)", "Tech Lead, Product Engineering", "Software Engineering Manager", "SDET II"])
    assert.equal(titleHasPhrase(t, "software engineer"), false, t);
  // Other words still become filters.
  const sr = parseQuery("senior software engineer remote python");
  assert.equal(sr.level, "Senior");
  assert.equal(sr.setting, "Remote");
  assert.deepEqual(sr.include, ["Python"]);
  assert.equal(sr.rest, '"software engineer"');
  assert.equal(parseQuery("swe").rest, '"software engineer"');
  assert.deepEqual(parseQuery("software").families, ["Software"], "the group word alone is unchanged");
});

test("engineer or developer typed loose asks for an engineer/developer title", async () => {
  const { parseQuery, titleHasPhrase } = await import("../lib/filters");
  const de = parseQuery("data engineer");
  assert.deepEqual(de.families, ["Data"]);
  assert.equal(de.rest, '"engineer"');
  assert.equal(titleHasPhrase("Senior Data Engineer", "engineer"), true);
  assert.equal(titleHasPhrase("Staff Data Scientist", "engineer"), false);
  const jd = parseQuery("java developer");
  assert.deepEqual(jd.include, ["Java"]);
  assert.equal(jd.rest, '"engineer"');
  assert.equal(titleHasPhrase("Java Software Engineer", "engineer"), true, "developer and engineer are one role");
  // A group word wins over "software": backend software engineer = Backend + engineer title.
  const be = parseQuery("backend software engineer");
  assert.deepEqual(be.families, ["Backend"]);
  assert.equal(be.rest, '"engineer"');
  // "engineering" is not a title ask.
  const em = parseQuery("engineering manager");
  assert.deepEqual(em.families, ["Eng management"]);
  assert.equal(em.rest, "");
});
