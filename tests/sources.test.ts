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

import { mapOracle, oracleJobUrl, parseOracleBoard } from "../lib/server/ats/oracle";
import { bamboohrLocation, mapBamboohr } from "../lib/server/ats/bamboohr";

test("Oracle board names", () => {
  assert.deepEqual(boardFromUrl("https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_45001/job/353365"), { ats: "oracle", board: "eeho.fa.us2.oraclecloud.com|CX_45001" });
  assert.deepEqual(boardFromUrl("https://ebuu.fa.ap1.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/requisitions"), { ats: "oracle", board: "ebuu.fa.ap1.oraclecloud.com|CX" });
  assert.equal(boardFromUrl("https://eeho.fa.us2.oraclecloud.com/fscmUI/faces/FuseWelcome"), null);
  assert.equal(parseOracleBoard("evil.com|CX"), null);
  assert.deepEqual(parseOracleBoard("eeho.fa.us2.oraclecloud.com|CX_45001"), { host: "eeho.fa.us2.oraclecloud.com", site: "CX_45001" });
});

test("Oracle jobs", () => {
  const b = parseOracleBoard("eeho.fa.us2.oraclecloud.com|CX_45001")!;
  const item = {
    Id: "353768",
    Title: " Platform Software Engineer ",
    PostedDate: "2026-12-12",
    PrimaryLocation: "Santa Clara, CA, United States",
    PrimaryLocationCountry: "US",
    WorkplaceTypeCode: "ORA_HYBRID",
    secondaryLocations: [{ Name: "Austin, TX, United States", CountryCode: "US" }],
  };
  const listOnly = mapOracle(b, item, null);
  assert.equal(listOnly.title, "Platform Software Engineer");
  assert.equal(listOnly.html, "");
  assert.equal(listOnly.workplace, "Hybrid");
  assert.deepEqual(listOnly.locations, ["Santa Clara, CA, United States", "Austin, TX, United States"]);
  assert.equal(listOnly.applyUrl, oracleJobUrl(b, "353768"));
  const full = mapOracle(b, item, { ...item, ExternalDescriptionStr: "<p>Build things</p>", ExternalQualificationsStr: "<ul><li>Go</li></ul>", JobFamily: "Software Engineering" });
  assert.match(full.html, /Build things[\s\S]*Qualifications[\s\S]*Go/);
  assert.equal(full.department, "Software Engineering");
});

test("BambooHR locations", () => {
  assert.deepEqual(bamboohrLocation({ location: { city: "Austin", state: "Texas" }, atsLocation: { country: null, state: null, city: null }, locationType: "0", isRemote: null }), { text: "Austin, Texas, USA", us: true, remote: false });
  assert.equal(bamboohrLocation({ location: { city: "Warrington", state: "Cheshire" }, atsLocation: { country: null, state: null, city: null }, locationType: "0", isRemote: null }).us, false);
  assert.deepEqual(bamboohrLocation({ location: { city: null, state: null }, atsLocation: { country: "United States", state: null, city: null }, locationType: "1", isRemote: null }), { text: "Remote - USA", us: true, remote: true });
  assert.equal(bamboohrLocation({ location: { city: "REMOTE", state: "Pennsylvania" }, atsLocation: null, locationType: "0", isRemote: null }).remote, true);
  assert.equal(bamboohrLocation({ location: { city: null, state: null }, atsLocation: null, locationType: "0", isRemote: null }).us, null);
});

test("BambooHR board names and jobs", () => {
  assert.deepEqual(boardFromUrl("https://acme.bamboohr.com/careers/105"), { ats: "bamboohr", board: "acme" });
  assert.deepEqual(boardFromUrl("https://acme.bamboohr.com/jobs/"), { ats: "bamboohr", board: "acme" });
  assert.equal(boardFromUrl("https://www.bamboohr.com/careers"), null);
  const p = mapBamboohr("acme", { id: "105", jobOpeningName: "Backend Engineer", departmentLabel: "Engineering", employmentStatusLabel: "Full-Time", location: { city: "Denver", state: "CO" }, atsLocation: null, locationType: "2", isRemote: null }, null);
  assert.equal(p.atsJobId, "105");
  assert.deepEqual(p.locations, ["Denver, CO, USA"]);
  assert.equal(p.workplace, "Hybrid");
  assert.equal(p.postingUrl, "https://acme.bamboohr.com/careers/105");
});

import { isPartnerPosting, notAnEmployer, staffingFeed, tooOld } from "../lib/server/collector";

test("boards that are not one employer hiring", () => {
  assert.match(notAnEmployer("prolificacademic", "Prolific Academic Ltd")!, /gig/);
  assert.match(notAnEmployer("signalfire", "SignalFire")!, /portfolio/);
  assert.match(notAnEmployer("pear-vc", "Pear VC")!, /portfolio/);
  assert.match(notAnEmployer("acme-ventures", "Acme Ventures")!, /investor/);
  assert.match(notAnEmployer("gitlabprospects", "GitLab Prospects")!, /second board/);
  assert.match(notAnEmployer("idmeuniversityrecruiting", "IDMe University Recruiting")!, /second board/);
  assert.match(notAnEmployer("designworkstalent", "Designworkstalent")!, /staffing/);
  for (const [b, n] of [["akunacapital", "Akuna Capital"], ["waabi", "Waabi"], ["vatic-labs", "Vatic Labs"], ["livekit", "LiveKit"], ["prolificdynamics", "Prolific Dynamics"]]) {
    assert.equal(notAnEmployer(b, n), null, n);
  }
});

import { jobviteLocation, jobviteNameFromHtml, mapJobvite, parseJobviteJob, parseJobviteList } from "../lib/server/ats/jobvite";

test("Jobvite board names", () => {
  assert.deepEqual(boardFromUrl("https://jobs.jobvite.com/egnyte/job/o2Cgvfw9"), { ats: "jobvite", board: "egnyte" });
  assert.deepEqual(boardFromUrl("https://jobs.jobvite.com/src-inc/jobs"), { ats: "jobvite", board: "src-inc" });
  assert.deepEqual(boardFromUrl("https://jobs.jobvite.com/NeoGenomics/search?q=&l="), { ats: "jobvite", board: "neogenomics" });
  assert.equal(boardFromUrl("https://jobs.jobvite.com/careers/payscale/jobs"), null);
  assert.equal(boardFromUrl("https://jobs.jobvite.com/egnyte"), null);
  assert.equal(boardFromUrl("https://www.jobvite.com/support/job-seeker-support"), null);
});

test("Jobvite list pages: search list and department tables", () => {
  const search = `<ul class="jv-job-list jv-search-list">
    <li class="job"><a class="jv-job-list-name" href="/neogenomics/job/oNMBufwo">Senior, Software Engineer (Python)</a>
      <p class="jv-job-list-location">
            Fort Myers,
            Florida
      </p></li>
    <li class="job"><a class="jv-job-list-name" href="/neogenomics/job/o2r7AfwU">Accessioning Technician I &amp; Lead</a>
      <p class="jv-job-list-location"> Remote, India </p></li></ul>
    <div class="jv-pagination"><div class="jv-pagination-text">1-50 of 63</div></div>`;
  assert.deepEqual(parseJobviteList("neogenomics", search), [
    { id: "oNMBufwo", title: "Senior, Software Engineer (Python)", location: "Fort Myers, Florida", department: null },
    { id: "o2r7AfwU", title: "Accessioning Technician I & Lead", location: "Remote, India", department: null },
  ]);
  const table = `<h3 class="h2">Engineering</h3><table class="jv-job-list"><tbody><tr>
    <td class="jv-job-list-name"><a href="/egnyte/job/oZD0AfwW">Staff Software Engineer - AI</a></td>
    <td class="jv-job-list-location">Remote, United States</td></tr></tbody></table>`;
  assert.deepEqual(parseJobviteList("egnyte", table), [{ id: "oZD0AfwW", title: "Staff Software Engineer - AI", location: "Remote, United States", department: "Engineering" }]);
});

test("Jobvite locations and jobs", () => {
  assert.deepEqual(jobviteLocation("Remote, United States"), { text: "Remote - USA", us: true, remote: true });
  assert.deepEqual(jobviteLocation("Aliso Viejo, California"), { text: "Aliso Viejo, California, USA", us: true, remote: false });
  assert.equal(jobviteLocation("Remote, India").us, false);
  assert.equal(jobviteLocation("").us, null);
  const html = `<script type="application/ld+json">{"@context":"http://schema.org","@type":"JobPosting","datePosted":"2026-10-14","description":"<p>Build</p>","title":"Staff Software Engineer - AI","jobLocation":[{"@type":"Place","address":{"addressLocality":"Mountain View","addressRegion":"California","addressCountry":"United States"}}]}</script>`;
  const d = parseJobviteJob(html)!;
  const p = mapJobvite("egnyte", { id: "oZD0AfwW", title: "Staff Software Engineer - AI", location: "Mountain View, California", department: "Engineering" }, d);
  assert.equal(p.html, "<p>Build</p>");
  assert.deepEqual(p.locations, ["Mountain View, California, USA"]);
  assert.equal(p.applyUrl, "https://jobs.jobvite.com/egnyte/job/oZD0AfwW/apply");
  assert.equal(p.postedAt?.toISOString().slice(0, 10), "2026-10-14");
  assert.equal(jobviteNameFromHtml(`<h1 class="jv-logo"><a href="/egnyte/jobs">Egnyte Careers   </a></h1>`), "Egnyte");
});

test("Jobvite: search-page headings are not departments; junk headers are not names", () => {
  const html = `<h3>Search</h3><ul><li><a class="jv-job-list-name" href="/src-inc/job/oO3jwfwq">Software Engineer</a><p class="jv-job-list-location">Syracuse, New York</p></li></ul>`;
  assert.equal(parseJobviteList("src-inc", html)[0].department, null);
  assert.equal(jobviteNameFromHtml(`<h1 class="jv-logo">Home Open positions Teams Values Slide 1 Slide 2 Join our team!</h1>`), null);
});

test("job aggregators and staffing agencies are not employers", () => {
  assert.match(notAnEmployer("jobgether", "Jobgether")!, /not an employer/);
  assert.match(notAnEmployer("decircletalentpartner", "deCircle")!, /staffing/);
  assert.match(notAnEmployer("SonsoftInc", "Sonsoft Inc")!, /not an employer/);
  assert.equal(notAnEmployer("stripe", "Stripe"), null);
  const client = "This position is listed on behalf of a partner company, who manages all applications.";
  const own = "Join our team building payments infrastructure.";
  assert.match(staffingFeed([client, client, client, own, own])!, /staffing or aggregator/);
  assert.match(staffingFeed(["Our client is a 15-person AI company", "Duration: 12 months", "C2C ok", own, own])!, /staffing/);
  assert.equal(staffingFeed([own, own, own, own, client]), null);
  assert.equal(staffingFeed([client, client]), null);
});

test("staffing names match with any suffix, and partner postings are spotted one by one (Dec 15)", () => {
  for (const n of ["Artech L.L.C.", "Artech Information System LLC", "Jobgether Inc", "TEKsystems", "Insight Global, LLC", "Robert Half"]) {
    assert.match(notAnEmployer(n.toLowerCase().replace(/\W/g, ""), n) ?? "", /staffing or job aggregator/, n);
  }
  for (const n of ["Paradice", "Stripe", "Applied Intuition", "Hayes Labs"]) assert.equal(notAnEmployer(n.toLowerCase(), n), null, n);
  assert.ok(isPartnerPosting("This position is posted by Jobgether on behalf of a partner company."));
  assert.ok(isPartnerPosting("Our client is a Series B fintech."));
  assert.ok(!isPartnerPosting("You'll advocate on behalf of our customers and partners."));
  assert.ok(!isPartnerPosting("We partner with clients across healthcare."));
  const now = new Date("2026-12-15T00:00:00Z");
  assert.ok(tooOld(new Date("2017-06-01T00:00:00Z"), now));
  assert.ok(!tooOld(new Date("2026-03-01T00:00:00Z"), now));
});

test("company names: board titles are cleaned and same-employer names match", async () => {
  const { cleanCompanyName, sameEmployerName } = await import("../lib/server/collector");
  assert.equal(cleanCompanyName("ATOMS Careers page"), "ATOMS");
  assert.equal(cleanCompanyName("Acme Careers"), "Acme");
  assert.equal(cleanCompanyName("Acme - Job Board"), "Acme");
  assert.equal(cleanCompanyName("Acme"), null);
  assert.equal(cleanCompanyName("Careers"), null);
  assert.ok(sameEmployerName("ATOMS Careers page", "Atoms"));
  assert.ok(sameEmployerName("Acme, Inc.", "acme"));
  assert.ok(!sameEmployerName("Atlas", "Atoms"));
});
