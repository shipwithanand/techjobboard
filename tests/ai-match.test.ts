import assert from "node:assert/strict";
import { test } from "node:test";
import { avoidedSkills, cleanProfile, dealBreaker, nearbyFamilies, scoreJob, skillKey, titleMatch, titleWords, whyLine, type MatchJob } from "../lib/ai-match";
import { normalize, simStrength, tasteVector } from "../lib/server/embed";
import { cleanFeedback } from "../lib/server/match-feedback";
import { FAMILIES } from "../lib/constants";
import type { Profile } from "../lib/types";

const me: Profile = {
  resumeName: "me.pdf",
  roles: ["Backend"],
  titles: [],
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
  avoidSkills: [],
  homeState: "",
  relocate: false,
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
  assert.ok(m.score >= 90, `score ${m.score}`);
  assert.deepEqual(m.matchedSkills, ["Go", "Postgres", "AWS"]);
  assert.deepEqual(m.missingSkills, []);
  assert.deepEqual(m.matchedNice, ["Kafka"]);
});

test("missing skills, wrong role, onsite and low pay each cost points", () => {
  const full = scoreJob(job, me).score;
  assert.ok(scoreJob({ ...job, mustHave: ["Rust", "C++", "AWS"] }, me).score < full - 10);
  assert.ok(scoreJob({ ...job, family: "Frontend" }, me).score <= full - 20);
  assert.equal(scoreJob({ ...job, family: "Infra / SRE" }, me).score, full - 10); // close role: half the role points
  const any = { ...me, setting: "" as const };
  assert.ok(scoreJob({ ...job, setting: "Onsite", location: "NYC" }, me).score <= full - 10);
  assert.ok(scoreJob({ ...job, pay: [100, 130] }, me).score <= full - 10);
  assert.ok(scoreJob({ ...job, pay: [140, 149] }, { ...any, minPay: 150 }).score < scoreJob(job, any).score);
});

test("skills: short lists and side skills count for less", () => {
  const pts = (mustHave: string[]) => scoreJob({ ...job, mustHave }, me).parts.find((p) => p.key === "skills")!.points;
  assert.ok(pts(["Go", "Postgres"]) < pts(["Go", "Postgres", "AWS", "Kubernetes", "Kafka"]));
  assert.ok(pts(["Kafka", "Kubernetes"]) <= pts(["Go", "Postgres"]));
  const side = { ...me, skills: [...me.skills, "a", "b", "c", "d", "e", "f", "g", "h", "Git", "SQL"] };
  assert.ok(scoreJob({ ...job, mustHave: ["Git", "SQL"] }, side).score < scoreJob({ ...job, mustHave: ["Go", "Postgres"] }, side).score);
});

test("experience: short by a lot scores low, no roles means any role", () => {
  const junior = { ...me, years: 1, level: "New grad" as const };
  assert.equal(scoreJob(job, junior).parts.find((p) => p.key === "level")!.points, 0);
  assert.equal(scoreJob({ ...job, family: "Data" }, { ...me, roles: [] }).parts.find((p) => p.key === "role")!.points, 20);
});

test("deal-breakers", () => {
  assert.equal(dealBreaker({ ...job, clearance: true }, me), "Needs a security clearance");
  assert.equal(dealBreaker({ ...job, visa: "no" }, { ...me, needsVisa: true }), "Doesn't sponsor visas, and you need sponsorship");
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

/* ---------- MVP 2: rather-skip, home state, feedback, taste ---------- */

const onsite: MatchJob = {
  family: "Backend", level: "Senior", yoe: "5+ yrs", setting: "Onsite", location: "Austin, TX", states: ["TX"], pay: [170, 220],
  mustHave: ["Go", "Postgres"], niceToHave: [], visa: null, clearance: false, employmentType: "full_time",
};

test("a job that needs a skill they skip is a deal-breaker", () => {
  const p = { ...me, setting: "" as const, avoidSkills: ["golang"] };
  assert.deepEqual(avoidedSkills(onsite, p), ["Go"]);
  assert.match(dealBreaker(onsite, p) ?? "", /Go/);
  assert.equal(dealBreaker(onsite, { ...me, setting: "" }), null);
});

test("on-site jobs outside their state score low unless they'd move", () => {
  const anywhere = { ...me, setting: "" as const };
  const tx = scoreJob(onsite, { ...anywhere, homeState: "TX" });
  const ca = scoreJob(onsite, { ...anywhere, homeState: "CA" });
  const move = scoreJob(onsite, { ...anywhere, homeState: "CA", relocate: true });
  const loc = (r: typeof tx) => r.parts.find((x) => x.key === "location")!;
  assert.equal(loc(tx).status, "good");
  assert.match(loc(tx).detail, /your state/);
  assert.equal(loc(ca).status, "miss");
  assert.equal(loc(move).status, "good");
  assert.ok(tx.score > ca.score);
  // Remote jobs never lose points for the state.
  const remote = scoreJob({ ...onsite, setting: "Remote", states: [] }, { ...anywhere, homeState: "CA" });
  assert.equal(loc(remote).status, "good");
});

test("why line names what fits in a few words", () => {
  const line = whyLine(scoreJob(onsite, { ...me, setting: "", homeState: "TX" }));
  assert.match(line, /2 of 2 skills/);
  assert.match(line, /right level/);
  assert.match(line, /in your state/);
});

test("profile input keeps the new answers, checked", () => {
  const p = cleanProfile({ ...me, avoidSkills: ["PHP", "", 5], homeState: "TX", relocate: true }, FAMILIES)!;
  assert.deepEqual(p.avoidSkills, ["PHP"]);
  assert.equal(p.homeState, "TX");
  assert.equal(p.relocate, true);
  assert.equal(cleanProfile({ ...me, homeState: "ZZ" }, FAMILIES)!.homeState, "");
});

test("feedback input is checked", () => {
  assert.deepEqual(cleanFeedback({ jobId: 5, verdict: "like" }), { jobId: 5, verdict: "like", reason: null, avoid: [], minPay: 0 });
  assert.equal(cleanFeedback({ jobId: -1, verdict: "like" }), null);
  assert.equal(cleanFeedback({ jobId: 5, verdict: "meh" }), null);
  assert.deepEqual(cleanFeedback({ jobId: 5, verdict: null })?.verdict, null);
  const f = cleanFeedback({ jobId: 5, verdict: "dislike", reason: "stack", avoid: ["Java", "Java", ""], minPay: 300 })!;
  assert.deepEqual(f.avoid, ["Java"]);
  assert.equal(f.minPay, 0); // minPay only counts with reason "pay"
  assert.equal(cleanFeedback({ jobId: 5, verdict: "dislike", reason: "pay", minPay: 180 })!.minPay, 180);
  assert.equal(cleanFeedback({ jobId: 5, verdict: "like", reason: "pay" })!.reason, null);
});

test("taste moves toward liked jobs and away from disliked ones", () => {
  const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  const me3 = [1, 0, 0];
  const liked = [[0, 1, 0]];
  const disliked = [[0, 0, 1]];
  const t = tasteVector(me3, liked, disliked);
  assert.ok(Math.abs(dot(t, t) - 1) < 1e-9);
  assert.ok(dot(t, liked[0]) > dot(normalize(me3), liked[0]));
  assert.ok(dot(t, disliked[0]) < 0);
  assert.ok(dot(t, me3) > 0.5); // still mostly their own profile
  assert.deepEqual(tasteVector(me3, [], []), [1, 0, 0]);
  assert.equal(simStrength(0.1), 0);
  assert.equal(simStrength(0.9), 1);
});

test("job titles compare by the words that say what the job is", () => {
  assert.deepEqual(titleWords("Sr. Full-Stack Developer (React)"), ["fullstack", "engineer", "react"]);
  assert.equal(titleMatch("Senior Software Engineer, Java", "Java Developer"), 1);
  assert.equal(titleMatch("Java Developer II", "Senior Java Developer"), 1); // level words don't count
  assert.equal(titleMatch("Back End Engineer", "Backend Engineer"), 1);
  assert.equal(titleMatch("SWE, Payments", "Software Engineer"), 1);
  assert.equal(titleMatch("Java Architect", "Java Developer"), 0.5); // the specific word, a different kind of job
  assert.equal(titleMatch("Software Engineer", "Backend Engineer"), 0);
  assert.equal(titleMatch("Software Engineering Manager", "Software Engineer"), 0);
  assert.equal(titleMatch("JavaScript Engineer", "Java Developer"), 0);
  assert.equal(titleMatch("Anything", ""), 0);
});

test("a wanted title lifts the role points, even outside the roles asked for", () => {
  const withTitles = { ...me, titles: ["Java Developer"] };
  const role = (j: MatchJob, p: Profile) => scoreJob(j, p).parts.find((x) => x.key === "role")!;
  // Right family, no titles given: full role points, as before.
  assert.equal(role(job, me).points, 20);
  // Titles given: a right-family job whose title doesn't match keeps 3/4.
  assert.equal(role({ ...job, title: "Backend Engineer" }, withTitles).points, 15);
  // A matching title counts in full, even in another family.
  const java = role({ ...job, family: "Software", title: "Senior Java Developer" }, withTitles);
  assert.equal(java.points, 20);
  assert.match(java.detail, /Java Developer/);
  assert.equal(scoreJob({ ...job, family: "Software", title: "Senior Java Developer" }, withTitles).titleMatch, 1);
  // A close title (same specific word, other kind of job) in the right family: in between.
  assert.equal(role({ ...job, title: "Java Architect" }, withTitles).points, 17.5);
  assert.match(whyLine(scoreJob({ ...job, title: "Java Developer" }, withTitles)), /your title/);
});

test("wanted titles are cleaned: trimmed, no repeats, at most 5", () => {
  const p = cleanProfile({ ...me, titles: [" Java Developer ", "java developer", "", 7, "A", "B", "C", "D", "E"] }, FAMILIES)!;
  assert.deepEqual(p.titles, ["Java Developer", "A", "B", "C", "D"]);
  assert.deepEqual(cleanProfile({ ...me, titles: undefined }, FAMILIES)!.titles, []);
});

/* ---------- must-haves are hard (Dec 15 feedback) ---------- */

test("remote as a must-have: on-site and hybrid jobs are out and capped below any remote job", () => {
  assert.match(dealBreaker({ ...job, setting: "Onsite" }, me) ?? "", /On-site, and you need remote/);
  assert.match(dealBreaker({ ...job, setting: "Hybrid" }, me) ?? "", /Hybrid/);
  const onsiteM = scoreJob({ ...job, setting: "Onsite", location: "NYC" }, me);
  const weakRemote = scoreJob({ ...job, mustHave: ["Rust", "C++", "Java"], family: "Frontend" }, me);
  assert.equal(onsiteM.score, 20);
  assert.ok(weakRemote.score > onsiteM.score, `${weakRemote.score} > ${onsiteM.score}`);
  // With no setting picked, on-site jobs are fine.
  assert.equal(dealBreaker({ ...job, setting: "Onsite" }, { ...me, setting: "" }), null);
});

test("a capped score says why, as its own line, and keeps the uncapped total", () => {
  const m = scoreJob({ ...job, visa: "no" }, { ...me, needsVisa: true });
  assert.equal(m.score, 20);
  assert.ok((m.total ?? 0) > 70, `total ${m.total}`);
  assert.deepEqual(m.cap, { max: 20, reasons: ["Doesn't sponsor visas, and you need sponsorship"] });
  assert.match(whyLine(m), /^Fails a must-have: doesn't sponsor visas/);
  // No cap when nothing fails.
  assert.equal(scoreJob(job, me).cap, undefined);
});

test("pay under their minimum is a must-have miss", () => {
  assert.match(dealBreaker({ ...job, pay: [100, 130] }, me) ?? "", /Pays up to \$130k, under your \$150k minimum/);
  assert.equal(dealBreaker({ ...job, pay: null }, me), null);
});
