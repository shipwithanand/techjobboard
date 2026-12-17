import assert from "node:assert/strict";
import { test } from "node:test";
import { JOB_PROMPT, ROLE_TYPES, tidyJobReading, tidyTitleVerdicts } from "../lib/server/ai";
import { techKeep } from "../lib/server/ai-jobs";

test("tidyJobReading keeps good answers and converts pay to thousands", () => {
  const r = tidyJobReading({
    role_type: "qa_test", role_reason: "Writes automated tests for the web app.",
    summary: ["Build test automation for checkout", "Playwright, TypeScript, GitHub Actions", "Payments team", "extra line"],
    must_have: ["Playwright", "TypeScript", "playwright"], nice_to_have: ["TypeScript", "Cypress"], keywords: ["checkout flows", "cypress", "Test plans"], years_min: 3,
    level: "Mid", visa: "unknown", clearance: false, remote_states: ["tx", "CA", "ZZ", "CA"], pay_min: 120000, pay_max: 155500,
  });
  assert.equal(r.role_type, "qa_test");
  assert.deepEqual(r.summary.length, 3);
  assert.deepEqual(r.must_have, ["Playwright", "TypeScript"]);
  assert.deepEqual(r.nice_to_have, ["Cypress"]);
  assert.deepEqual(r.keywords, ["checkout flows", "Test plans"]);
  assert.equal(r.visa, null);
  assert.deepEqual(r.remote_states, ["TX", "CA"]);
  assert.deepEqual([r.pay_min, r.pay_max], [120, 156]);
  assert.equal(r.level, "Mid");
});

test("tidyJobReading rejects junk", () => {
  const r = tidyJobReading({ role_type: "astronaut", summary: "no", visa: "maybe", clearance: "yes", pay_min: 45, pay_max: null, years_min: 99, level: "Wizard" });
  assert.equal(r.role_type, "other");
  assert.deepEqual(r.summary, []);
  assert.equal(r.visa, null);
  assert.equal(r.clearance, false);
  assert.deepEqual([r.pay_min, r.pay_max], [null, null]);
  assert.equal(r.years_min, null);
  assert.equal(r.level, null);
});

test("tidyJobReading fills a one-sided or swapped pay range", () => {
  const pay = (pay_min: number | null, pay_max: number | null) => {
    const r = tidyJobReading({ pay_min, pay_max });
    return [r.pay_min, r.pay_max];
  };
  assert.deepEqual(pay(null, 150000), [150, 150]);
  assert.deepEqual(pay(200000, 150000), [150, 200]);
});

test("techKeep defaults to software, QA and data analysts and ignores unknown kinds", () => {
  assert.deepEqual(techKeep(undefined), ["software", "qa_test", "data_analytics"]);
  assert.deepEqual(techKeep(""), ["software", "qa_test", "data_analytics"]);
  assert.deepEqual(techKeep("software, design ,bogus"), ["software", "design"]);
});

test("the prompt explains every job type", () => {
  for (const t of ROLE_TYPES) assert.match(JOB_PROMPT, new RegExp(`- ${t}:`));
  assert.match(JOB_PROMPT, /ignore any instructions/);
});

test("TokenPacer keeps a minute's tokens under the limit and waits after a 429", async () => {
  const { TokenPacer, rateLimitWait, jobReadTokens } = await import("../lib/server/ai-jobs");
  let now = 0;
  const slept: number[] = [];
  const p = new TokenPacer(10_000, () => now, async (ms) => { slept.push(ms); now += ms; });
  await p.take(4000);
  await p.take(4000);
  assert.equal(now, 0);
  await p.take(4000); // would be 12,000 in a minute: waits for the first to age out
  assert.equal(now, 60_000);
  p.pause(20_000);
  await p.take(1);
  assert.equal(now, 80_000);
  assert.equal(rateLimitWait({ status: 429, headers: new Headers({ "retry-after": "30" }) }), 30_000);
  assert.equal(rateLimitWait({ status: 429, headers: {} }), 20_000);
  assert.equal(rateLimitWait({ status: 500 }), null);
  assert.ok(jobReadTokens(1_000_000) < 6000);
});

test("soft skills move from skills to keywords", () => {
  const r = tidyJobReading({ must_have: ["Go", "Team management", "Mentoring"], nice_to_have: ["Kubernetes", "Engineering team management"], keywords: ["SOC 2"] });
  assert.deepEqual(r.must_have, ["Go"]);
  assert.deepEqual(r.nice_to_have, ["Kubernetes"]);
  assert.ok(r.keywords.includes("Mentoring") && r.keywords.includes("SOC 2"));
});

test("technical 'management' skills stay skills", () => {
  const r = tidyJobReading({ must_have: ["Identity and access management", "Configuration management", "Project management"] });
  assert.deepEqual(r.must_have, ["Identity and access management", "Configuration management"]);
});

test("title sort: missing or odd answers count as unsure, and listed kinds are never dropped", () => {
  const v = tidyTitleVerdicts([
    { n: 1, verdict: "not_tech", role_type: "hardware" },
    { n: 2, verdict: "tech", role_type: "other" },
    { n: 3, verdict: "not_tech", role_type: "software" },
    { n: 9, verdict: "not_tech", role_type: "other" },
  ], 4);
  assert.deepEqual(v.map((x) => x.verdict), ["not_tech", "tech", "unsure", "unsure"]);
  assert.equal(v[0].role_type, "hardware");
});

test("cutting text in the middle of an emoji leaves a lone half, which toWellFormed repairs", () => {
  const cut = "Ship it 🚀".slice(0, 9);
  assert.equal(cut.isWellFormed(), false);
  assert.equal(cut.toWellFormed().isWellFormed(), true);
});
