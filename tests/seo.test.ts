import assert from "node:assert/strict";
import { test } from "node:test";
import { jobIdFromSlug, jobSlug } from "../lib/job-url";
import { breadcrumbJsonLd, jobPostingJsonLd, logoUrlFor, minYears, parsePlace } from "../lib/server/job-posting";
import { SAMPLE } from "../lib/sample-data";

test("job slugs", () => {
  assert.equal(jobSlug(48213, "Stripe", "Senior Backend Engineer (Payments)"), "48213-stripe-senior-backend-engineer-payments");
  assert.equal(jobSlug(7, "Ünïcode Co.", "C++ / Rust Dev"), "7-unicode-co-c-rust-dev");
  assert.ok(jobSlug(1, "A".repeat(50), "B".repeat(60)).length <= 82);
  assert.equal(jobIdFromSlug("48213-stripe-senior"), 48213);
  assert.equal(jobIdFromSlug("48213"), 48213);
  assert.equal(jobIdFromSlug("stripe-48213"), null);
});

test("US places from ATS location strings", () => {
  assert.deepEqual(parsePlace("Austin, TX"), { city: "Austin", state: "TX" });
  assert.deepEqual(parsePlace("New York, New York, United States"), { city: "New York", state: "NY" });
  assert.deepEqual(parsePlace("Seattle, Washington"), { city: "Seattle", state: "WA" });
  assert.deepEqual(parsePlace("Washington, DC"), { city: "Washington", state: "DC" });
  assert.deepEqual(parsePlace("San Francisco"), { city: "San Francisco", state: "CA" });
  assert.deepEqual(parsePlace("NYC"), { city: "New York", state: "NY" });
  assert.deepEqual(parsePlace("California"), { city: null, state: "CA" });
  assert.deepEqual(parsePlace("Hybrid - Boston, MA"), { city: "Boston", state: "MA" });
  assert.equal(parsePlace("Remote"), null);
  assert.equal(parsePlace("Remote - US"), null);
  assert.equal(parsePlace("London, UK"), null);
});

test("JobPosting markup", () => {
  const job = { ...SAMPLE[0], setting: "Hybrid" as const, pay: [150, 200] as [number, number], employmentType: null };
  const ld = jobPostingJsonLd(job, {
    description: "We build payments.\n<script>alert(1)</script>",
    responsibilities: [], requirements: [], locations: ["Seattle, WA", "Seattle, WA", "Remote - US"],
    postedAt: new Date("2026-12-01T00:00:00Z"), domain: "stripe.com",
  }, "https://example.com/jobs/1-x", new Date("2026-12-13T00:00:00Z"));
  assert.equal(ld.validThrough, "2027-01-12T00:00:00.000Z");
  assert.equal(ld["@type"], "JobPosting");
  assert.equal(ld.datePosted, "2026-12-01T00:00:00.000Z");
  assert.equal(ld.employmentType, "FULL_TIME");
  assert.deepEqual(ld.jobLocation, [{ "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Seattle", addressRegion: "WA", addressCountry: "US" } }]);
  assert.equal(ld.jobLocationType, undefined);
  assert.deepEqual((ld.baseSalary as { value: unknown }).value, { "@type": "QuantitativeValue", minValue: 150000, maxValue: 200000, unitText: "YEAR" });
  assert.ok(!String(ld.description).includes("<script>"));
  assert.deepEqual((ld.hiringOrganization as { sameAs: string }).sameAs, "https://stripe.com");

  const remote = jobPostingJsonLd({ ...job, setting: "Remote", pay: null }, { description: "", responsibilities: ["Ship"], requirements: [], locations: ["Remote"], postedAt: new Date(), domain: null }, "u");
  assert.equal(remote.jobLocationType, "TELECOMMUTE");
  assert.deepEqual(remote.applicantLocationRequirements, { "@type": "Country", name: "USA" });
  assert.equal(remote.jobLocation, undefined);
  assert.equal(remote.baseSalary, undefined);
  assert.match(String(remote.description), /<li>Ship<\/li>/);

  // An office job we can't place is still an office job in the US, not a remote one.
  const unplaced = jobPostingJsonLd({ ...job, setting: "Onsite", pay: [120, 120] }, { description: "x", responsibilities: [], requirements: [], locations: ["Building 4"], postedAt: new Date(), domain: null }, "u");
  assert.equal(unplaced.jobLocationType, undefined);
  assert.equal(unplaced.applicantLocationRequirements, undefined);
  assert.deepEqual(unplaced.jobLocation, { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "US" } });
  assert.deepEqual((unplaced.baseSalary as { value: unknown }).value, { "@type": "QuantitativeValue", value: 120000, unitText: "YEAR" });
  assert.equal(unplaced.directApply, false);
});

test("breadcrumb markup", () => {
  const ld = breadcrumbJsonLd([["Companies", "https://x.dev/companies"], ["Stripe", "https://x.dev/companies/stripe"]]);
  assert.equal(ld["@type"], "BreadcrumbList");
  assert.deepEqual((ld.itemListElement as unknown[])[1], { "@type": "ListItem", position: 2, name: "Stripe", item: "https://x.dev/companies/stripe" });
});

test("JobPosting logo and years of experience", () => {
  assert.equal(logoUrlFor("https://x.dev", "stripe.com"), "https://x.dev/api/logo?d=stripe.com");
  assert.equal(logoUrlFor("https://x.dev", null), null);
  assert.equal(minYears("3–5 yrs"), 3);
  assert.equal(minYears("5+ yrs"), 5);
  assert.equal(minYears(""), null);
  assert.equal(minYears("0–2 yrs"), null);
  const job = { ...SAMPLE[0], yoe: "5+ yrs" };
  const extras = { description: "x", responsibilities: [], requirements: [], locations: [], postedAt: new Date(), domain: "stripe.com" };
  const ld = jobPostingJsonLd(job, { ...extras, logoUrl: "https://x.dev/api/logo?d=stripe.com" }, "u");
  assert.equal((ld.hiringOrganization as { logo: string }).logo, "https://x.dev/api/logo?d=stripe.com");
  assert.deepEqual(ld.experienceRequirements, { "@type": "OccupationalExperienceRequirements", monthsOfExperience: 60 });
  const none = jobPostingJsonLd({ ...job, yoe: "" }, extras, "u");
  assert.equal(none.experienceRequirements, undefined);
  assert.equal((none.hiringOrganization as { logo?: string }).logo, undefined);
});
