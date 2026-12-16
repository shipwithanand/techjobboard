import assert from "node:assert/strict";
import { test } from "node:test";
import { checkHost, fetchCareersite, hostsFromList, isJobPage, ldPay, ldPlace, listCareersitePostings, manyEmployers, mapLdJob, parseJobPosting, titleFromPath } from "../lib/server/ats/careersite";
import { boardDomain } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";


test("career sites: job pages and titles from addresses", () => {
  const host = "careers.acme.com";
  const yes = ["https://careers.acme.com/jobs/senior-software-engineer-12345", "https://careers.acme.com/en/job/R123/backend-developer", "https://www.careers.acme.com/careers/data-engineer"];
  const no = ["https://careers.acme.com/jobs", "https://careers.acme.com/jobs/search", "https://careers.acme.com/jobs/team/engineering", "https://other.com/jobs/software-engineer", "https://careers.acme.com/blog/post"];
  for (const u of yes) assert.equal(isJobPage(new URL(u), host), true, u);
  for (const u of no) assert.equal(isJobPage(new URL(u), host), false, u);
  assert.equal(titleFromPath("/jobs/senior-software-engineer-12345"), "senior software engineer");
  assert.equal(titleFromPath("/en/job/R123/backend-developer"), "backend developer");
  assert.equal(titleFromPath("/jobs/12345"), null);
  assert.equal(titleFromPath("/jobs/3f9a2c1d7e8b"), null);
});

test("career sites: hosts that are job boards or hiring systems are refused", () => {
  assert.equal(checkHost("Careers.Acme.com"), "careers.acme.com");
  for (const h of ["www.indeed.com", "boards.greenhouse.io", "acme.wd5.myworkdayjobs.com", "jobs.lever.co", "not a host"]) assert.throws(() => checkHost(h), h);
  assert.deepEqual(hostsFromList("pld\tcount\nwww.acme.com\t120\nhttps://careers.beta.io/x\t3\nindeed.com\t9000\n"), ["acme.com", "careers.beta.io"]);
  assert.equal(boardDomain("careersite", "careers.acme.com"), "acme.com");
});

test("career sites: JobPosting JSON-LD (in an @graph) becomes a posting", () => {
  const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"JobPosting","title":"Senior Software Engineer","description":"<p>Build Go services.</p><ul><li>5+ years of experience</li></ul>","datePosted":"2026-12-10","validThrough":"2027-02-01","employmentType":"FULL_TIME","hiringOrganization":{"@type":"Organization","name":"Acme Inc."},"jobLocation":[{"@type":"Place","address":{"addressLocality":"Austin","addressRegion":"Texas","addressCountry":"US"}}],"baseSalary":{"@type":"MonetaryAmount","currency":"USD","value":{"@type":"QuantitativeValue","minValue":150000,"maxValue":190000,"unitText":"YEAR"}}}]}</script></head></html>`;
  const j = parseJobPosting(html);
  assert.ok(j);
  const p = mapLdJob(new URL("https://careers.acme.com/jobs/senior-software-engineer-1"), j!, new Date("2026-12-16"))!;
  assert.deepEqual([p.title, p.locations, p.pay, p.employmentType, p.atsJobId], ["Senior Software Engineer", ["Austin, TX, USA"], [150, 190], "FULL_TIME", "/jobs/senior-software-engineer-1"]);
  assert.ok(normalize(p, "acme", new Date("2026-12-16")), "passes the normal job rules");
  // Expired postings are dropped.
  assert.equal(mapLdJob(new URL("https://x.com/jobs/a-b"), { ...j!, validThrough: "2026-01-01" }, new Date("2026-12-16")), null);
  // Remote, US only; escaped HTML in the description.
  const r = mapLdJob(new URL("https://x.com/jobs/a-b"), { title: "Backend Engineer", description: "&lt;p&gt;Hi&lt;/p&gt;", jobLocationType: "TELECOMMUTE", applicantLocationRequirements: { name: "USA" } })!;
  assert.deepEqual([r.locations, r.workplace, r.html], [["Remote - USA"], "Remote", "<p>Hi</p>"]);
  assert.deepEqual(ldPlace({ addressLocality: "Toronto", addressRegion: "ON", addressCountry: "CA" }), { text: "Toronto, ON, CA", us: false });
  assert.deepEqual(ldPay({ currency: "USD", value: { minValue: 50, maxValue: 70, unitText: "HOUR" } }), [104, 146]);
  assert.equal(ldPay({ currency: "EUR", value: { value: 80000 } }), null);
});

test("career sites: many employers on one site = a job board", () => {
  assert.equal(manyEmployers(new Map([["Acme", 18], ["Acme Labs", 1]])), false);
  assert.equal(manyEmployers(new Map([["A", 3], ["B", 3], ["C", 2]])), true);
});

/** A tiny fake site served through a stubbed fetch. */
function fakeSite(pages: Record<string, string>) {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const u = String(input);
    calls.push(u);
    const body = pages[u];
    return new Response(body ?? "not found", { status: body == null ? 404 : 200 });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

const ld = (title: string, city = "Seattle", region = "WA") =>
  `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", title, description: "<p>Write TypeScript and Go.</p>", datePosted: "2026-12-12", hiringOrganization: { name: "Beta Corp" }, jobLocation: { address: { addressLocality: city, addressRegion: region, addressCountry: "US" } } })}</script>`;

test("career sites: the verifier reads software-looking pages only, the collector skips jobs it holds", async () => {
  const o = "https://jobs.beta.com";
  const titles = ["software-engineer", "senior-backend-engineer", "data-engineer", "frontend-developer", "site-reliability-engineer"];
  const pages: Record<string, string> = {
    [`${o}/robots.txt`]: `User-agent: *\nDisallow: /jobs/private\nSitemap: ${o}/sitemap-jobs.xml`,
    [`${o}/sitemap-jobs.xml`]: `<urlset>${[...titles, "warehouse-associate", "account-executive", "private/secret-engineer"].map((t, i) => `<url><loc>${o}/jobs/${t}-${i}</loc><lastmod>2026-12-1${i % 9}</lastmod></url>`).join("")}<url><loc>${o}/jobs</loc></url></urlset>`,
  };
  titles.forEach((t, i) => (pages[`${o}/jobs/${t}-${i}`] = ld(t.replace(/-/g, " "))));
  const site = fakeSite(pages);
  try {
    const list = await listCareersitePostings("jobs.beta.com");
    assert.equal((list as unknown as { feedSize: number }).feedSize, 8, "every job page counts toward the feed");
    assert.equal(list.length, 5);
    assert.ok(!site.calls.some((u) => /warehouse|account-executive|private/.test(u)), "non-software and robots-blocked pages are never opened");
    const { careersiteName } = await import("../lib/server/ats/careersite");
    assert.equal(careersiteName("jobs.beta.com"), "Beta Corp");

    site.calls.length = 0;
    const got = await fetchCareersite("jobs.beta.com", { known: new Set(["/jobs/software-engineer-0", "/jobs/data-engineer-2"]) });
    assert.equal(got.filter((p) => p.unchanged).length, 2);
    assert.equal(got.filter((p) => !p.unchanged).length, 3);
    assert.ok(!site.calls.some((u) => /software-engineer-0|data-engineer-2/.test(u)), "held jobs are not re-read");
  } finally {
    site.restore();
  }
});
