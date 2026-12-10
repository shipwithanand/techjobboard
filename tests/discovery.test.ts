import assert from "node:assert/strict";
import { test } from "node:test";
import { readClearance, readEmploymentType, readVisa } from "../lib/server/classify";
import { boardFromUrl, fromCsv } from "../lib/server/discovery";
import { isUsLocation } from "../lib/server/location";

test("board names from ATS URLs", () => {
  assert.deepEqual(boardFromUrl("https://boards.greenhouse.io/Stripe/jobs/123"), { ats: "greenhouse", board: "stripe" });
  assert.deepEqual(boardFromUrl("https://job-boards.greenhouse.io/figma"), { ats: "greenhouse", board: "figma" });
  assert.deepEqual(boardFromUrl("https://boards.greenhouse.io/embed/job_board?for=acme&b=x"), { ats: "greenhouse", board: "acme" });
  assert.deepEqual(boardFromUrl("https://jobs.lever.co/plaid/abc-123"), { ats: "lever", board: "plaid" });
  assert.deepEqual(boardFromUrl("https://jobs.eu.lever.co/mistral"), { ats: "lever", board: "eu:mistral" });
  assert.deepEqual(boardFromUrl("https://jobs.ashbyhq.com/OpenAI/123"), { ats: "ashby", board: "OpenAI" });
  assert.equal(boardFromUrl("https://boards.greenhouse.io/robots.txt"), null);
  assert.equal(boardFromUrl("https://jobs.ashbyhq.com/api/x"), null);
  assert.equal(boardFromUrl("https://example.com/stripe"), null);
});

test("CSV import", () => {
  const list = fromCsv('platform,slug,company\ngreenhouse,Stripe,"Stripe, Inc."\nworkday,acme,Acme\nashby,Linear,Linear\n');
  assert.deepEqual(list, [
    { ats: "greenhouse", board: "stripe", name: "Stripe, Inc." },
    { ats: "ashby", board: "Linear", name: "Linear" },
  ]);
});

test("visa sponsorship", () => {
  assert.equal(readVisa("We are unable to sponsor visas for this role."), "no");
  assert.equal(readVisa("Candidates must be authorized to work in the US without the need for visa sponsorship."), "no");
  assert.equal(readVisa("Visa sponsorship is not available for this position."), "no");
  assert.equal(readVisa("We sponsor H-1B visas and support transfers."), "yes");
  assert.equal(readVisa("This role is eligible for visa sponsorship."), "yes");
  assert.equal(readVisa("Great benefits and a fun team."), null);
});

test("security clearance", () => {
  assert.equal(readClearance("Software Engineer, TS/SCI", ""), true);
  assert.equal(readClearance("Backend Engineer", "Must hold an active Secret clearance."), true);
  assert.equal(readClearance("Backend Engineer", "No clearance required."), false);
  assert.equal(readClearance("Backend Engineer", "We value security and clean code."), false);
});

test("employment type", () => {
  assert.equal(readEmploymentType(null, "Software Engineering Intern, Summer 2027"), "internship");
  assert.equal(readEmploymentType("Full time", "Backend Engineer"), "full_time");
  assert.equal(readEmploymentType("FullTime", "Backend Engineer"), "full_time");
  assert.equal(readEmploymentType("Contract", "Backend Engineer"), "contract");
  assert.equal(readEmploymentType(null, "Backend Engineer (Contract)"), "contract");
  assert.equal(readEmploymentType(null, "Backend Engineer"), null);
});

test("US locations", () => {
  for (const l of ["San Francisco, CA", "Remote - US", "Remote", "New York", "Austin, Texas", "Remote, North America", "US-Remote"]) assert.ok(isUsLocation(l), l);
  for (const l of ["London, UK", "Toronto, ON", "Bengaluru, India", "Remote - Canada", "Remote, LATAM", "Remote - EMEA", "Berlin"]) assert.ok(!isUsLocation(l), l);
});

test("company website from apply links", async () => {
  const { domainFromLinks } = await import("../lib/server/collector");
  assert.equal(domainFromLinks(["https://stripe.com/jobs/search?gh_jid=1", "https://www.stripe.com/jobs/2"]), "stripe.com");
  assert.equal(domainFromLinks(["https://careers.acme.io/x", "https://boards.greenhouse.io/acme/jobs/2", "https://careers.acme.io/y"]), "acme.io");
  assert.equal(domainFromLinks(["https://boards.greenhouse.io/acme/jobs/1", "https://jobs.lever.co/acme/2"]), null);
});
