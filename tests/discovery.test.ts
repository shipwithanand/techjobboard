import assert from "node:assert/strict";
import { test } from "node:test";
import { readClearance, readEmploymentType, readVisa } from "../lib/server/classify";
import { boardFromUrl, fromCommonCrawl, fromCsv, type Candidate } from "../lib/server/discovery";
import { isUsLocation } from "../lib/server/location";
import { normalize } from "../lib/server/normalize";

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
  assert.deepEqual(boardFromUrl("https://apply.workable.com/Huggingface/j/ABC123/"), { ats: "workable", board: "huggingface" });
  assert.deepEqual(boardFromUrl("https://acme.workable.com/jobs/1"), { ats: "workable", board: "acme" });
  assert.equal(boardFromUrl("https://www.workable.com/pricing"), null);
  assert.equal(boardFromUrl("https://apply.workable.com/api/v1/x"), null);
  assert.deepEqual(boardFromUrl("https://jobs.smartrecruiters.com/Visa/7444-software-engineer"), { ats: "smartrecruiters", board: "Visa" });
  assert.deepEqual(boardFromUrl("https://careers.smartrecruiters.com/ServiceNow"), { ats: "smartrecruiters", board: "ServiceNow" });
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

test("Workable postings", async () => {
  const { mapWorkable } = await import("../lib/server/ats/workable");
  const flat = mapWorkable({ title: " Backend Engineer ", shortcode: "AB12", employment_type: "Full-time", telecommuting: true, city: "Austin", state: "Texas", country: "United States", published_on: "2026-12-01", description: "<p>Go</p>", url: "https://apply.workable.com/acme/j/AB12/" }, "acme");
  assert.equal(flat.title, "Backend Engineer");
  assert.deepEqual(flat.locations, ["Remote - Austin, Texas, United States"]);
  assert.equal(flat.workplace, "Remote");
  assert.equal(flat.employmentType, "Full-time");
  assert.ok(isUsLocation(flat.locations[0]));
  const nested = mapWorkable({ title: "SRE", shortcode: "X", location: { location_str: "Belgrade, Serbia", workplace_type: "on_site" }, locations: [{ city: "Belgrade", country_name: "Serbia" }] }, "acme");
  assert.equal(nested.workplace, "Onsite");
  assert.equal(nested.applyUrl, "https://apply.workable.com/acme/j/X/apply/");
  assert.equal(nested.postingUrl, "https://apply.workable.com/acme/j/X/");
  assert.ok(nested.locations.includes("Belgrade, Serbia"));
});

test("SmartRecruiters postings", async () => {
  const { mapSmartRecruiters } = await import("../lib/server/ats/smartrecruiters");
  const p = mapSmartRecruiters(
    {
      id: "744",
      name: "Software Engineer",
      releasedDate: "2026-12-01T10:00:00.000Z",
      location: { city: "Austin", region: "TX", country: "us", hybrid: true },
      typeOfEmployment: { id: "permanent", label: "Full-time" },
      jobAd: { sections: { jobDescription: { title: "Job Description", text: "<p>Build APIs</p>" }, qualifications: { title: "Qualifications", text: "<ul><li>Go</li></ul>" } } },
      postingUrl: "https://jobs.smartrecruiters.com/Acme/744-software-engineer",
      applyUrl: "https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/744?dcr_ci=Acme",
    },
    "Acme",
  );
  assert.deepEqual(p.locations, ["Austin, TX, USA"]);
  assert.equal(p.workplace, "Hybrid");
  assert.match(p.html, /Build APIs[\s\S]*Go/);
  assert.equal(p.applyUrl, "https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/744?dcr_ci=Acme");
  assert.equal(p.postingUrl, "https://jobs.smartrecruiters.com/Acme/744-software-engineer");
  assert.equal(p.employmentType, "Full-time");
});

test("company website from job descriptions", async () => {
  const { domainFromText } = await import("../lib/server/collector");
  const crusoe = ['<p>Learn more at <a href="https://www.crusoe.ai/about">crusoe.ai</a>. See <a href="https://www.eeoc.gov/x">EEOC</a></p>', "Email careers@crusoe.ai"];
  assert.equal(domainFromText(crusoe, "Crusoe", "crusoe"), "crusoe.ai");
  assert.equal(domainFromText(['<a href="https://www.rocketlabusa.com/careers">x</a>'], "Rocket Lab Corporation", "rocketlab"), "rocketlabusa.com");
  assert.equal(domainFromText(['<a href="https://careers.lucidmotors.com/x">x</a>'], "Lucid Motors", "lucidmotors"), "lucidmotors.com");
  assert.equal(domainFromText(['<a href="https://www.eeoc.gov/x">EEOC</a> <a href="https://boards.greenhouse.io/acme">x</a>'], "Acme", "acme"), null);
});

test("locations: placeholders dropped, US first", async () => {
  const { cleanLocations } = await import("../lib/server/location");
  assert.deepEqual(cleanLocations(["N/A", "San Francisco, CA"]), ["San Francisco, CA"]);
  assert.deepEqual(cleanLocations(["PERM - N/A", "Location Place Holder", "Remote - US"]), ["Remote - US"]);
  assert.deepEqual(cleanLocations(["Remote - Canada: Select locations", "London, UK", "Remote - US"]), ["Remote - US", "Remote - Canada: Select locations", "London, UK"]);
  assert.deepEqual(cleanLocations(["Any location, Canada", "Any location, United States"]), ["Any location, United States", "Any location, Canada"]);
  assert.deepEqual(cleanLocations(["Remote - Canada", "Remote - US"], false), ["Remote - Canada", "Remote - US"]);
});

test("company blurbs are not role summaries", async () => {
  const { isCompanyBlurb } = await import("../lib/server/jobs");
  assert.ok(isCompanyBlurb("About Anthropic Anthropic’s mission is to create reliable, interpretable, and steerable AI systems.", "Anthropic"));
  assert.ok(isCompanyBlurb("Anduril Industries is a defense technology company with a mission to transform U.", "Anduril"));
  assert.ok(isCompanyBlurb("Who We Are Lightning AI is the company behind PyTorch Lightning.", "Lightning AI"));
  assert.ok(isCompanyBlurb("Attentive® is the AI marketing platform for 1:1 personalization.", "Attentive"));
  assert.ok(!isCompanyBlurb("Build and operate backend services and APIs for the cloud platform.", "Lambda"));
  assert.ok(!isCompanyBlurb("Design evaluation frameworks for generative model outputs.", "Hearst"));
});

test("board names for Gem, Rippling and Recruitee", () => {
  assert.deepEqual(boardFromUrl("https://jobs.gem.com/11x-ai/am9icG9zdDq8"), { ats: "gem", board: "11x-ai" });
  assert.equal(boardFromUrl("https://jobs.gem.com/_offboarded_309046_1792432879"), null);
  assert.equal(boardFromUrl("https://jobs.gem.com/api/x"), null);
  assert.deepEqual(boardFromUrl("https://ats.rippling.com/rippling/jobs/96601a74"), { ats: "rippling", board: "rippling" });
  assert.deepEqual(boardFromUrl("https://ats.rippling.com/en-GB/Acme-Co/jobs"), { ats: "rippling", board: "Acme-Co" });
  assert.equal(boardFromUrl("https://ats.rippling.com/internal/x"), null);
  assert.deepEqual(boardFromUrl("https://12build.recruitee.com/o/med-sr-product-designer"), { ats: "recruitee", board: "12build" });
  assert.equal(boardFromUrl("https://www.recruitee.com/pricing"), null);
  assert.equal(boardFromUrl("https://recruitee.com/"), null);
});

test("Gem postings", async () => {
  const { mapGem } = await import("../lib/server/ats/gem");
  const p = mapGem({
    id: "am9i",
    title: " Senior Backend Engineer ",
    absolute_url: "https://jobs.gem.com/acme/am9i",
    content: "<p>Build APIs in Go</p>",
    departments: [{ name: "Engineering" }],
    location: { name: "" },
    offices: [{ name: "San Francisco (On-Site) OR Remote", location: { name: "" } }, { name: "New York", location: { name: "New York, NY" } }],
    location_type: "in_office",
    employment_type: "full_time",
    first_published_at: "2026-12-01T10:00:00Z",
  });
  assert.equal(p.title, "Senior Backend Engineer");
  assert.deepEqual(p.locations, ["San Francisco (On-Site) OR Remote", "New York", "New York, NY"]);
  const canada = mapGem({ id: "c", title: "Software Engineer [REMOTE - Canada]", absolute_url: "u", location: { name: "Canada - Remote" }, offices: [{ name: "Remote - Canada", location: { name: "Canada - Remote" } }, { name: "REMOTE", location: { name: "" } }] });
  assert.deepEqual(canada.locations, ["Remote - Canada", "Canada - Remote"]);
  assert.equal(normalize(canada, "acme"), null, "Canada-only remote job is not open to the US");
  const sf = mapGem({ id: "s", title: "Software Engineer, Agents", absolute_url: "u", location: { name: "United States" }, offices: [{ name: "San Francisco (On-Site)", location: { name: "United States" } }] });
  assert.deepEqual(sf.locations, ["San Francisco (On-Site)", "United States"]);
  assert.equal(p.workplace, "Onsite");
  assert.equal(p.department, "Engineering");
  assert.equal(p.applyUrl, "https://jobs.gem.com/acme/am9i");
  assert.equal(p.postedAt?.toISOString(), "2026-12-01T10:00:00.000Z");
  assert.equal(readEmploymentType(p.employmentType, p.title), "full_time");
});

test("Recruitee offers", async () => {
  const { mapRecruitee } = await import("../lib/server/ats/recruitee");
  const p = mapRecruitee({
    id: 42,
    title: "Software Engineer",
    description: "<p>Ship features</p>",
    requirements: "<ul><li>TypeScript</li></ul>",
    locations: [{ city: "Austin", state_code: "TX", country: "United States", country_code: "US" }],
    department: "Engineering",
    remote: false,
    hybrid: true,
    on_site: true,
    careers_url: "https://acme.recruitee.com/o/software-engineer",
    careers_apply_url: "https://acme.recruitee.com/o/software-engineer/c/new",
    published_at: "2026-12-07 15:29:38 UTC",
    employment_type_code: "fulltime_permanent",
    salary: { min: "120000", max: "150000", period: "year", currency: "USD" },
  });
  assert.deepEqual(p.locations, ["Austin, TX, USA"]);
  assert.ok(isUsLocation(p.locations[0]));
  assert.equal(p.workplace, "Hybrid");
  assert.deepEqual(p.pay, [120, 150]);
  assert.match(p.html, /Ship features[\s\S]*TypeScript/);
  assert.equal(p.postedAt?.toISOString(), "2026-12-07T15:29:38.000Z");
  assert.equal(p.applyUrl, "https://acme.recruitee.com/o/software-engineer/c/new");
  const remote = mapRecruitee({ id: 1, title: "x", careers_url: "u", remote: true, salary: { min: 4000, max: 5000, period: "month", currency: "EUR" } });
  assert.deepEqual(remote.locations, ["Remote"]);
  assert.equal(remote.pay, null);
});

test("Rippling jobs", async () => {
  const { mapRippling } = await import("../lib/server/ats/rippling");
  const p = mapRippling(
    {
      uuid: "b175",
      name: "Analytics Engineer",
      description: { role: "<p>Model data in SQL and dbt</p>", company: "<p>About Rippling</p>" },
      workLocations: ["San Francisco, CA", "New York, NY"],
      department: { name: "Accounting Data", base_department: "Finance" },
      employmentType: { label: "SALARIED_FT", id: "Salaried, full-time" },
      createdOn: "2026-12-09T10:24:55.955000-08:00",
      url: "https://ats.rippling.com/rippling/jobs/b175",
      payRangeDetails: [{ location: "US Tier 1", currency: "USD", frequency: "YEAR", rangeStart: 130000, rangeEnd: 160000 }],
    },
    ["New York, NY", "Remote (US)"],
  );
  assert.deepEqual(p.locations, ["San Francisco, CA", "New York, NY", "Remote (US)"]);
  assert.deepEqual(p.pay, [130, 160]);
  assert.match(p.html, /dbt[\s\S]*About Rippling/);
  assert.equal(p.postedAt?.toISOString(), "2026-12-09T18:24:55.955Z");
  assert.equal(readEmploymentType(p.employmentType, p.title), "full_time");
});

function stubCommonCrawl() {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const json = (b: unknown) => new Response(typeof b === "string" ? b : JSON.stringify(b));
    if (url.endsWith("collinfo.json")) return json([{ id: "CC-TEST", "cdx-api": "https://cc.test/index" }]);
    if (url.includes("showNumPages")) return json({ pages: 1 });
    if (url.includes(encodeURIComponent("jobs.gem.com/*"))) return json(`{"url":"https://jobs.gem.com/acme/1"}\n{"url":"https://jobs.gem.com/beta"}\n`);
    if (url.includes(encodeURIComponent("jobs.lever.co/*"))) return json(`{"url":"https://jobs.lever.co/plaid/x"}\n{"url":"https://jobs.gem.com/acme/2"}\n`);
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return () => (globalThis.fetch = real);
}

test("Common Crawl: boards are handed over after each pattern, each board once", async () => {
  const restore = stubCommonCrawl();
  try {
    const batches: Candidate[][] = [];
    const all = await fromCommonCrawl({ patterns: ["jobs.gem.com/*", "jobs.lever.co/*"], onBatch: async (l) => batches.push(l) });
    assert.deepEqual(batches.map((b) => b.map((c) => `${c.ats}/${c.board}`)), [["gem/acme", "gem/beta"], ["lever/plaid"]]);
    assert.equal(all.length, 3);
  } finally {
    restore();
  }
});

test("Common Crawl: past the deadline no index pages are read", async () => {
  const restore = stubCommonCrawl();
  try {
    const batches: Candidate[][] = [];
    const all = await fromCommonCrawl({ patterns: ["jobs.gem.com/*"], deadline: Date.now(), onBatch: async (l) => batches.push(l) });
    assert.equal(all.length, 0);
    assert.equal(batches.length, 0);
  } finally {
    restore();
  }
});
