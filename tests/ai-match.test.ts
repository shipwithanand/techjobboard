import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanProfile, dealBreaker, nearbyFamilies, scoreJob, skillKey, type MatchJob } from "../lib/ai-match";
import { FAMILIES } from "../lib/constants";
import type { Profile } from "../lib/types";

const me: Profile = {
  resumeName: "me.pdf",
  roles: ["Backend"],
  level: "Senior",
  years: 6,
  skills: ["Golang", "PostgreSQL", "Kubernetes", "Amazon Web Services (AWS)", "Kafka"],
  setting: "Remote",
  minPay: 150,
  needsVisa: false,
  noClearance: true,
  noContract: false,
  dailyEmail: true,
  summary: "",
};

const job: MatchJob = {
  family: "Backend",
  level: "Senior",
  yoe: "5+ yrs",
  setting: "Remote",
  location: "Remote US",
  pay: [170, 220],
  mustHave: ["Go", "Postgres", "AWS"],
  niceToHave: ["Kafka", "Terraform"],
  visa: null,
  clearance: false,
  employmentType: null,
};

test("skill names compare across spellings", () => {
  assert.equal(skillKey("Golang"), skillKey("Go"));
  assert.equal(skillKey("PostgreSQL"), skillKey("Postgres"));
  assert.equal(skillKey("Amazon Web Services (AWS)"), skillKey("AWS"));
  assert.equal(skillKey("React.js"), skillKey("React"));
  assert.equal(skillKey("Node"), skillKey("Node.js"));
  assert.notEqual(skillKey("Java"), skillKey("JavaScript"));
});

test("a job that fits on every count scores high", () => {
  const m = scoreJob(job, me);
  assert.ok(m.score >= 95, `score ${m.score}`);
  assert.deepEqual(m.matchedSkills, ["Go", "Postgres", "AWS"]);
  assert.deepEqual(m.missingSkills, []);
  assert.deepEqual(m.matchedNice, ["Kafka"]);
});

test("missing skills, wrong role, onsite and low pay each cost points", () => {
  const full = scoreJob(job, me).score;
  assert.ok(scoreJob({ ...job, mustHave: ["Rust", "C++", "AWS"] }, me).score < full - 20);
  assert.ok(scoreJob({ ...job, family: "Frontend" }, me).score <= full - 20);
  assert.equal(scoreJob({ ...job, family: "Infra / SRE" }, me).score, full - 10); // close role: half the role points
  assert.ok(scoreJob({ ...job, setting: "Onsite", location: "NYC" }, me).score <= full - 10);
  assert.ok(scoreJob({ ...job, pay: [100, 130] }, me).score <= full - 10);
});

test("experience: short by a lot scores low, no roles means any role", () => {
  const junior = { ...me, years: 1, level: "New grad" as const };
  assert.equal(scoreJob(job, junior).parts.find((p) => p.key === "level")!.points, 0);
  assert.equal(scoreJob({ ...job, family: "Data" }, { ...me, roles: [] }).parts.find((p) => p.key === "role")!.points, 20);
});

test("deal-breakers", () => {
  assert.equal(dealBreaker({ ...job, clearance: true }, me), "Needs a security clearance");
  assert.equal(dealBreaker({ ...job, visa: "no" }, { ...me, needsVisa: true }), "Says it can't sponsor visas");
  assert.equal(dealBreaker({ ...job, employmentType: "contract" }, { ...me, noContract: true }), "Contract job");
  assert.equal(dealBreaker(job, me), null);
  assert.ok(scoreJob({ ...job, clearance: true }, me).score <= 20);
});

test("nearby roles include the asked-for ones", () => {
  const f = nearbyFamilies(["Backend"]);
  assert.ok(f.includes("Backend") && f.includes("Software") && !f.includes("Frontend"));
  assert.deepEqual(nearbyFamilies([]), []);
});

test("cleanProfile checks and caps untrusted input", () => {
  const p = cleanProfile({ roles: ["Backend", "Nope", "Data", "Mobile", "Frontend"], level: "Boss", years: 99, skills: ["Go", "Go", 3, "x".repeat(99)], setting: "Moon", minPay: -5, needsVisa: "yes", dailyEmail: undefined }, FAMILIES)!;
  assert.deepEqual(p.roles, ["Backend", "Data", "Mobile"]);
  assert.equal(p.level, "Mid");
  assert.equal(p.years, 50);
  assert.deepEqual(p.skills, ["Go"]);
  assert.equal(p.setting, "");
  assert.equal(p.minPay, 0);
  assert.equal(p.needsVisa, false);
  assert.equal(p.dailyEmail, true);
  assert.equal(cleanProfile(null, FAMILIES), null);
});
