import assert from "node:assert/strict";
import { test } from "node:test";
import { icimsRobotsAllows, mapIcims, parseIcimsSitemap, parseJobPosting } from "../lib/server/ats/icims";
import { parseRobots } from "../lib/server/ats/workday";
import { boardFromUrl } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";

test("iCIMS board names from URLs", () => {
  assert.deepEqual(boardFromUrl("https://careers-axway.icims.com/jobs/1234/software-engineer/job"), { ats: "icims", board: "careers-axway" });
  assert.deepEqual(boardFromUrl("https://careers-australia-atlassian.icims.com/jobs/search?ss=1"), { ats: "icims", board: "careers-australia-atlassian" });
  // Not job pages, iCIMS's own sites, or no portal-customer dash.
  assert.equal(boardFromUrl("https://careers-axway.icims.com/connect"), null);
  assert.equal(boardFromUrl("https://www.icims.com/jobs/1/x/job"), null);
  assert.equal(boardFromUrl("https://careers.icims.com/jobs/1/x/job"), null);
  assert.equal(boardFromUrl("https://developer-community.icims.com/jobs/x"), null);
});

test("iCIMS robots.txt", () => {
  const typical = `User-agent: *
Sitemap: https://careers-x.icims.com/sitemap.xml
Disallow: /jobs/*referral
Disallow: /jobs/referral
Disallow: /jobs/*login
Disallow: /jobs/login
Disallow: /jobs/*candidate
Disallow: /jobs/candidate
Disallow: /jobs/reminder
Disallow: /connect`;
  assert.equal(icimsRobotsAllows(parseRobots(typical)), true);
  assert.equal(icimsRobotsAllows(parseRobots("User-agent: *\nDisallow: /jobs/")), false);
  assert.equal(icimsRobotsAllows(parseRobots("User-agent: *\nDisallow: /")), false);
  assert.equal(icimsRobotsAllows(parseRobots("User-agent: TechJobBoardBot\nDisallow: /sitemap.xml\n\nUser-agent: *\nDisallow:")), false);
});

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://careers-acme.icims.com/jobs/intro</loc></url>
<url><loc>https://careers-acme.icims.com/jobs/2911/senior-software-engineer%2c-platform/job</loc><lastmod>2026-12-08T03:03:38-05:00</lastmod></url>
<url><loc>https://careers-acme.icims.com/jobs/3010/registered-nurse/job</loc><lastmod>2026-12-01T10:00:00-05:00</lastmod></url>
<url><loc>https://careers-acme.icims.com/jobs/2911/senior-software-engineer%2c-platform/job</loc></url>
<url><loc>https://other-portal.icims.com/jobs/1/x/job</loc></url>
</urlset>`;

test("iCIMS sitemap", () => {
  const jobs = parseIcimsSitemap(SITEMAP, "careers-acme");
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].id, "2911");
  assert.equal(jobs[0].title, "senior software engineer, platform");
  assert.equal(jobs[0].url, "https://careers-acme.icims.com/jobs/2911/senior-software-engineer%2c-platform/job");
  assert.equal(jobs[0].lastmod?.toISOString(), "2026-12-08T08:03:38.000Z");
});

const PAGE = `<html><head><script type="application/ld+json">${JSON.stringify({
  "@context": "http://schema.org",
  "@type": "JobPosting",
  title: "Senior Software Engineer, Platform",
  description: "<h2>Overview</h2><p>Build our platform in Go and Kubernetes.</p><h2>Qualifications</h2><ul><li>5+ years of experience</li></ul>",
  datePosted: "2024-12-12T01:59:24.281Z",
  employmentType: "FULL_TIME",
  occupationalCategory: "Engineering",
  hiringOrganization: { "@type": "Organization", name: "Acme", sameAs: "UNAVAILABLE" },
  jobLocation: [
    { "@type": "Place", address: { addressLocality: "Austin", addressRegion: "TX", addressCountry: "US", postOfficeBoxNumber: "UNAVAILABLE" } },
    { "@type": "Place", address: { addressLocality: "Sydney", addressRegion: "NSW", addressCountry: "AU" } },
  ],
  baseSalary: { "@type": "MonetaryAmount", currency: "USD", value: { "@type": "QuantitativeValue", minValue: 150000, maxValue: 190000, unitText: "YEAR" } },
}).replace(/\//g, "\\/")}</script></head><body></body></html>`;

test("iCIMS job page", () => {
  const [job] = parseIcimsSitemap(SITEMAP, "careers-acme");
  const p = mapIcims(parseJobPosting(PAGE), job);
  assert.equal(p.atsJobId, "2911");
  assert.equal(p.title, "Senior Software Engineer, Platform");
  assert.deepEqual(p.locations, ["Austin, TX", "Sydney, NSW, AU"]);
  assert.equal(p.department, "Engineering");
  assert.equal(p.employmentType, "FULL_TIME");
  assert.deepEqual(p.pay, [150, 190]);
  // The JSON-LD date is not real: the sitemap's lastmod is used.
  assert.equal(p.postedAt?.toISOString(), "2026-12-08T08:03:38.000Z");
  assert.equal(p.postingUrl, job.url);
  assert.match(p.html, /Kubernetes/);
  const n = normalize(p, "acme", new Date("2026-12-12T00:00:00Z"));
  assert.ok(n);
  assert.equal(n.employmentType, "full_time");
  assert.equal(n.payMin, 150);
});

test("iCIMS remote and placeholder fields", () => {
  const [job] = parseIcimsSitemap(SITEMAP, "careers-acme");
  const ld = {
    "@type": "JobPosting",
    title: "Data Engineer",
    description: "<p>x</p>",
    employmentType: "OTHER",
    occupationalCategory: "UNAVAILABLE",
    jobLocationType: "TELECOMMUTE",
    applicantLocationRequirements: { "@type": "Country", name: "USA" },
    jobLocation: { address: { addressLocality: "UNAVAILABLE", addressRegion: "UNAVAILABLE", addressCountry: "US" } },
  };
  const p = mapIcims(ld, job);
  assert.deepEqual(p.locations, ["Remote - USA", "United States"]);
  assert.equal(p.workplace, "Remote");
  assert.equal(p.department, null);
  assert.equal(p.employmentType, null);
  assert.throws(() => parseJobPosting("<html>no data</html>"));
});
