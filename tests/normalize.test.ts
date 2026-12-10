import assert from "node:assert/strict";
import { test } from "node:test";
import { mapAshby } from "../lib/server/ats/ashby";
import { mapGreenhouse } from "../lib/server/ats/greenhouse";
import { mapLever } from "../lib/server/ats/lever";
import { normalize } from "../lib/server/normalize";
import { ashbyJobs, greenhouseJobs, leverJobs } from "./fixtures/postings";

const now = new Date("2026-12-09T12:00:00Z");

test("greenhouse posting -> job", () => {
  const [a, b, c] = greenhouseJobs.jobs.map((j) => normalize(mapGreenhouse(j), "acme", now));
  assert.ok(a);
  assert.equal(a.family, "Backend");
  assert.equal(a.level, "Senior");
  assert.equal(a.setting, "Remote");
  assert.equal(a.yoe, "5+ yrs");
  assert.equal(a.payMin, 180);
  assert.equal(a.payMax, 220);
  assert.equal(a.onCall, true);
  assert.deepEqual(a.skillsMust, ["Go", "Postgres"]);
  assert.deepEqual(a.skillsNice, ["Kafka", "Kubernetes"]);
  assert.deepEqual(a.responsibilities, ["Build and run the Go services that move money", "Join the on-call rotation one week in six"]);
  assert.equal(a.postedAt.toISOString(), "2026-12-07T14:00:00.000Z");
  assert.equal(a.applyUrl, "https://boards.greenhouse.io/acme/jobs/7001");
  assert.equal(b, null, "sales role is dropped");
  // With the board known, Apply goes straight to Greenhouse's hosted form; the posting page is kept.
  const direct = mapGreenhouse(greenhouseJobs.jobs[0], "acme");
  assert.equal(direct.applyUrl, "https://job-boards.greenhouse.io/embed/job_app?for=acme&token=7001");
  assert.equal(direct.postingUrl, "https://boards.greenhouse.io/acme/jobs/7001");
  assert.ok(c);
  assert.equal(c.level, "New grad");
  assert.equal(c.setting, "Hybrid");
  assert.equal(c.payMax, null);
  assert.deepEqual(c.skillsMust, ["React", "TypeScript"]);
});

test("lever posting -> job", () => {
  const [a, b] = leverJobs.map((j) => normalize(mapLever(j), "acme", now));
  assert.ok(a);
  assert.equal(a.family, "ML / AI");
  assert.equal(a.setting, "Hybrid");
  assert.deepEqual([a.payMin, a.payMax], [165, 210]);
  assert.deepEqual(a.responsibilities, ["Train ranking models with PyTorch", "Run online experiments"]);
  assert.ok(a.skillsMust.includes("PyTorch") && a.skillsMust.includes("Python"));
  assert.equal(a.department, "ML");
  assert.match(a.applyUrl, /\/apply$/);
  assert.doesNotMatch(a.postingUrl, /\/apply$/);
  assert.equal(b, null);
});

test("ashby posting -> job", () => {
  const a = normalize(mapAshby(ashbyJobs.jobs[0]), "acme", now);
  assert.ok(a);
  assert.equal(a.family, "Infra / SRE");
  assert.equal(a.level, "Staff+");
  assert.equal(a.setting, "Hybrid");
  assert.equal(a.location, "Seattle +1");
  assert.deepEqual([a.payMin, a.payMax], [230, 280]);
  assert.deepEqual(a.skillsMust, ["Kubernetes", "Terraform"]);
  assert.match(a.applyUrl, /\/application$/);
});

test("unchanged posting keeps its hash", () => {
  const p = mapGreenhouse(greenhouseJobs.jobs[0]);
  assert.equal(normalize(p, "acme", now)!.contentHash, normalize(p, "acme", new Date())!.contentHash);
});
