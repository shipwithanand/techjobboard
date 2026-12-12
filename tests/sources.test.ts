import assert from "node:assert/strict";
import { test } from "node:test";
import { amazonLocations, mapAmazon, type AmazonJob } from "../lib/server/ats/amazon";
import { efLocation, eightfoldName, mapEightfold, parseEightfoldBoard } from "../lib/server/ats/eightfold";
import { parseRobotsRules, robotsAllowsPath } from "../lib/server/ats/robots";
import { boardDomain, boardFromUrl } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";

test("robots.txt with Allow lines: longest rule wins", () => {
  // Eightfold's robots.txt (Dec 2026).
  const ef = parseRobotsRules(`User-agent: *
Disallow: /
Allow: /$
Allow: /careers
Allow: /api/apply
Allow: /api/pcsx
Allow: /login`);
  assert.equal(robotsAllowsPath(ef, "/api/pcsx/search?domain=microsoft.com"), true);
  assert.equal(robotsAllowsPath(ef, "/api/pcsx/position_details?position_id=1"), true);
  assert.equal(robotsAllowsPath(ef, "/admin"), false);
  assert.equal(robotsAllowsPath(ef, "/"), true);
  // amazon.jobs: only /internal is shut.
  const amzn = parseRobotsRules("User-agent: AhrefsBot\nDisallow: /\n\nUser-agent: *\nDisallow: /internal\nDisallow: /en/internal");
  assert.equal(robotsAllowsPath(amzn, "/en/search.json"), true);
  assert.equal(robotsAllowsPath(amzn, "/en/internal/jobs"), false);
  // Our own group wins over "*".
  const own = parseRobotsRules("User-agent: TechJobBoardBot\nDisallow: /api/\n\nUser-agent: *\nDisallow:");
  assert.equal(robotsAllowsPath(own, "/api/pcsx/search"), false);
  assert.equal(robotsAllowsPath([], "/anything"), true);
  // Wildcards and $.
  const wild = parseRobotsRules("User-agent: *\nDisallow: /*?q=\nAllow: /jobs$");
  assert.equal(robotsAllowsPath(wild, "/search?q=x"), false);
  assert.equal(robotsAllowsPath(wild, "/jobs"), true);
});

test("Eightfold board names", () => {
  assert.deepEqual(parseEightfoldBoard("apply.careers.microsoft.com|microsoft.com"), { host: "apply.careers.microsoft.com", domain: "microsoft.com" });
  assert.equal(parseEightfoldBoard("hp.eightfold.ai"), null);
  assert.equal(parseEightfoldBoard("bad host|x.com"), null);
  assert.deepEqual(boardFromUrl("https://ralliant.eightfold.ai/careers/job/1133910144935?domain=ralliant.com&utm_source=linkedin"), { ats: "eightfold", board: "ralliant.eightfold.ai|ralliant.com" });
  // No employer domain in the link: can't call the API, so not a board.
  assert.equal(boardFromUrl("https://10xgenomics.eightfold.ai/careers"), null);
  assert.equal(boardFromUrl("https://app.eightfold.ai/careers?domain=x.com"), null);
  assert.equal(boardFromUrl("https://acme.eightfold.ai/careers?domain=eightfold.ai"), null);
  assert.equal(eightfoldName("ralliant.eightfold.ai|ralliant.com"), "Ralliant");
  assert.equal(boardDomain("eightfold", "micron.eightfold.ai|micron.com"), "micron.com");
  assert.equal(boardDomain("greenhouse", "stripe"), null);
});

test("Eightfold positions", () => {
  assert.equal(efLocation("Redmond, WA, US"), "Redmond, WA, USA");
  assert.equal(efLocation("US"), "United States");
  assert.equal(efLocation("MD,US"), "MD, USA");
  const b = parseEightfoldBoard("apply.careers.microsoft.com|microsoft.com")!;
  const p = mapEightfold(
    {
      id: 1970393557055973,
      name: "Software Engineer II & Senior Software Engineer - AI Inference and Serving (CoreAI) ",
      locations: ["United States, Washington, Redmond"],
      standardizedLocations: ["Redmond, WA, US", "US"],
      postedTs: 1796820899,
      department: "Software Engineering",
      workLocationOption: "onsite",
      positionUrl: "/careers/job/1970393557055973",
      publicUrl: "https://apply.careers.microsoft.com/careers/job/1970393557055973",
      efcustomTextWorkSite: ["3 days / week in-office"],
      efcustomTextEmploymentType: ["Full-Time"],
      jobDescription:
        "<p>Build model serving in C++ and Python on Kubernetes.</p><p>Software Engineering IC3 - The typical base pay range for this role across the U.S. is USD $102,100 - $202,200 per year.</p>",
    },
    b,
  );
  assert.equal(p.atsJobId, "1970393557055973");
  assert.deepEqual(p.locations, ["Redmond, WA, USA", "United States"]);
  assert.equal(p.workplace, "Hybrid");
  assert.equal(p.postedAt?.toISOString(), new Date(1796820899 * 1000).toISOString());
  assert.equal(p.applyUrl, "https://apply.careers.microsoft.com/careers/job/1970393557055973");
  const n = normalize(p, "microsoft", new Date("2026-12-12T00:00:00Z"));
  assert.ok(n);
  assert.equal(n.employmentType, "full_time");
  assert.equal(n.payMin, 102);
  // A list item without its details yet.
  const bare = mapEightfold({ id: 5, name: "Data Engineer", standardizedLocations: ["US"], workLocationOption: "remote" }, b);
  assert.equal(bare.workplace, "Remote");
  assert.equal(bare.postingUrl, "https://apply.careers.microsoft.com/careers/job/5");
});

const AMZN: AmazonJob = {
  id: "5d91bcaf-b36d-457d-8cbb-a46efebd743d",
  id_icims: "10627390",
  title: "Sr. SDE, Forward Deployment Engineering",
  description: "A Forward Deployed Engineer writes production-grade software in Python and Go.<br/>USA, CA, East Palo Alto - 193,300.00 - 261,500.00 USD annually<br/>USA, WA, Seattle - 168,100.00 - 227,400.00 USD annually",
  basic_qualifications: "- 5+ years of non-internship professional software development experience",
  preferred_qualifications: "- Experience with React, TypeScript",
  job_category: "Software Development",
  job_path: "/en/jobs/10627390/sr-forward-deployed-engineer-forward-deployment-engineering",
  url_next_step: "https://account.amazon.jobs/jobs/10627390/apply",
  posted_date: "December 11, 2026",
  job_schedule_type: "full-time",
  country_code: "USA",
  city: "East Palo Alto",
  state: "CA",
  locations: [
    JSON.stringify({ city: "Seattle", region: "WA", normalizedCountryCode: "USA", type: "ONSITE", normalizedLocation: "Seattle, Washington, USA" }),
    JSON.stringify({ city: "East Palo Alto", region: "CA", normalizedCountryCode: "USA", type: "ONSITE" }),
    "not json",
  ],
};

test("Amazon jobs", () => {
  const p = mapAmazon(AMZN);
  assert.equal(p.atsJobId, "10627390");
  assert.deepEqual(p.locations, ["Seattle, WA, USA", "East Palo Alto, CA, USA"]);
  assert.equal(p.postingUrl, "https://www.amazon.jobs/en/jobs/10627390/sr-forward-deployed-engineer-forward-deployment-engineering");
  assert.equal(p.applyUrl, "https://account.amazon.jobs/jobs/10627390/apply");
  assert.equal(p.department, "Software Development");
  assert.match(p.html, /Basic qualifications/);
  assert.equal(p.postedAt?.getFullYear(), 2026);
  const n = normalize(p, "amazon", new Date("2026-12-12T00:00:00Z"));
  assert.ok(n);
  assert.equal(n.employmentType, "full_time");
  // Bands for Seattle (168-227k) and East Palo Alto (193-262k): this job is in both.
  assert.deepEqual(p.pay, [168, 262]);
  assert.equal(n.payMin, 168);
  assert.deepEqual(mapAmazon({ ...AMZN, locations: [JSON.stringify({ city: "Seattle", region: "WA", normalizedCountryCode: "USA" })] }).pay, [168, 227]);
  // Remote and no locations list.
  const r = amazonLocations({ ...AMZN, locations: [JSON.stringify({ city: "Austin", region: "TX", normalizedCountryCode: "USA", type: "VIRTUAL" })] });
  assert.equal(r.remote, true);
  assert.deepEqual(amazonLocations({ ...AMZN, locations: [] }).locations, ["East Palo Alto, CA, USA"]);
});
