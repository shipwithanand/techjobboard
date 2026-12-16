import assert from "node:assert/strict";
import { test } from "node:test";
import { boardToken, careersLinks, guessDomains, linksToBoard, looksLikeName, nameKeys, siteFromCareersPage, titleNamesCompany } from "../lib/company-sites";

test("careers page link to the company's own site", () => {
  const html = `<a href="https://www.k2space.com/"><img src="https://cdn.k2space.com/logo.png"></a><a href="https://boards.greenhouse.io/k2space/jobs/1">x</a>`;
  assert.equal(siteFromCareersPage(html, "K2 Space"), "k2space.com");
});

test("image servers and hiring tools are not the company's site", () => {
  assert.equal(siteFromCareersPage(`<img src="https://app.ripplingcdn.com/a.png"><link href="https://fonts.googleapis.com/x">`, "Rippling"), null);
  assert.equal(siteFromCareersPage(`<img src="https://static.acme-assets.com/a.png">`, "Acme"), null);
});

test("unrelated sites on the page are ignored", () => {
  assert.equal(siteFromCareersPage(`<a href="https://www.eeoc.gov/poster">EEO</a><a href="https://benefitsco.com">b</a>`, "Clera"), null);
});

test("name keys and guesses", () => {
  assert.deepEqual(nameKeys("Edgewater Federal Solutions, Inc.").words, ["edgewater", "federal", "solutions"]);
  assert.ok(guessDomains("Bedrock Robotics").includes("bedrockrobotics.com"));
  assert.ok(guessDomains("Bedrock Robotics").includes("bedrock.ai"));
  assert.ok(looksLikeName("apptronik.com", nameKeys("Apptronik")));
  assert.ok(!looksLikeName("swift.com", nameKeys("Clera")));
});

test("title must name the company", () => {
  assert.ok(titleNamesCompany("<title>Socure | Identity verification</title>", "Socure"));
  assert.ok(!titleNamesCompany("<title>Swift - global payments</title>", "The Swift Group LLC Federal"));
});

test("a guessed site must link back to the same hiring board", () => {
  assert.equal(boardToken("eu:acme"), "acme");
  assert.ok(linksToBoard(`<a href="https://boards.greenhouse.io/muonspace">Jobs</a>`, "greenhouse", "muonspace"));
  assert.ok(linksToBoard(`<a href="https://jobs.ashbyhq.com/socure">Careers</a>`, "ashby", "socure"));
  // Same name, different company: links to some other board.
  assert.ok(!linksToBoard(`<a href="https://boards.greenhouse.io/othercorp">Jobs</a>`, "greenhouse", "muonspace"));
  assert.ok(!linksToBoard(`<p>We are hiring muonspace fans</p>`, "greenhouse", "muonspace"));
});

test("follows same-site careers links one step", () => {
  const links = careersLinks(`<a href="/careers">Careers</a><a href="https://other.com/jobs">x</a><a href="/about">a</a>`, "https://acme.com/");
  assert.deepEqual(links, ["https://acme.com/careers"]);
});
