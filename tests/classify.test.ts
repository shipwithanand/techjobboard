import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyFamily, classifyLevel, classifySetting, mostlyNonSoftwareTitles, readPay, readYoe } from "../lib/server/classify";

test("tech vs not tech", () => {
  const cases: [string, string | null][] = [
    ["Senior Backend Engineer, Payments", "Backend"],
    ["Software Engineer", "Software"],
    ["Software Engineer, Sales Tools", "Software"],
    ["Staff Software Engineer, Finance Platform", "Software"],
    ["Machine Learning Engineer", "ML / AI"],
    ["Research Scientist, Language Models", "ML / AI"],
    ["Data Scientist", "Data"],
    ["Data Analyst", "Data"],
    ["Site Reliability Engineer III", "Infra / SRE"],
    ["iOS Engineer", "Mobile"],
    ["Frontend Engineer", "Frontend"],
    ["Full Stack Developer", "Full-stack"],
    ["Firmware Engineer", "Embedded"],
    ["Security Engineer, Detection", "Security"],
    ["SDET", "QA / Test"],
    // Amazon writes "SDE" for Software Development Engineer.
    ["SDE II, Ads Platform", "Software"],
    ["SDE, Constellation Operations, Amazon Leo", "Software"],
    ["Sr. SDM, AFSS", "Eng management"],
    ["Engineering Manager, Platform", "Eng management"],
    ["Sales Engineer", null],
    ["Solutions Architect", null],
    ["Customer Success Manager", null],
    ["Technical Recruiter", null],
    ["Product Manager, AI", null],
    ["Mechanical Engineer", null],
    ["Account Executive", null],
    ["Product Designer", null],
    ["Financial Analyst", null],
    ["Support Engineer", null],
    ["Office Manager", null],
    ["Propulsion Engineer", null],
    ["Field CTO", null],
    ["Chip Physical Design Engineer", null],
    // Civil and infrastructure roles from engineering firms (AECOM, Dec 14).
    ["Rail Crossing Engineer", null],
    ["Senior Traffic / Intelligent Transportation Systems (ITS) Engineer", null],
    ["Sr. Transportation Highway/Roadway Engineer - 8+ Years of Experience", null],
    ["Bridge Design Project Engineer IV", null],
    ["Environmental Design Engineer - PFAS Remediation Focused", null],
    ["Entry-Level Water/Wastewater Engineer", null],
    ["Fire Protection Engineer", null],
    ["Inside Plant (ISP) Fiber Optic Engineer – High-Tech Connectivity, Data Centers - Remote (U.S.)", null],
    ["Software Engineer, Transportation", "Software"],
    ["Data Engineer, Rail Analytics", "Data"],
    ["Software Engineer, Traffic", "Software"],
    ["Principal User Researcher, Member Trust", null],
    ["Plant-Microbial Interactions with Cryogenic NanoSIMS - Postdoctoral Researcher", null],
    ["Postdoctoral Researcher, Machine Learning", "ML / AI"],
    ["IT Systems Engineer", null],
    ["Forward Deployed Engineer", null],
    ["Developer Relations Engineer", null],
    ["Senior Developer Marketing Specialist", null],
    ["Legal Engineer", null],
    ["Senior RF Design Engineer", null],
    ["Data Center Engineer", null],
    ["Forward Deployed Software Engineer", "Software"],
    ["Software Engineer, GNC", "Software"],
    ["Engineering Manager, Site Reliability Engineering", "Eng management"],
    ["Manager, Client Platform Engineering", "Eng management"],
    ["Data Scientist, Growth Marketing", "Data"],
    ["Senior Engineer, Backend, Procurement", "Backend"],
    ["Sr. CAD Engineer, Closures", null],
    ["Sr. Engineer, Closures Systems", null],
    ["Staff Network Engineer, BOM & Design Automation (Contract)", null],
    ["Senior Network Engineer, Network Architecture (Contract)", "Infra / SRE"],
    ["Software Engineer, Powertrain Controls", "Software"],
    ["Senior Engineer - Project Controls", null],
    ["Application Engineer II - Chillers", null],
    ["IT Associate Engineer – Infrastructure Network", null],
    ["Senior Principal Engineer, SharePoint & Collaboration Platforms", null],
    ["Senior IT Client Platform Engineer", null],
    ["Principal Resident Engineer", null],
    ["Senior Security Engineer (PreSales) - DoD / IC", null],
    ["Senior Application Security Engineer", "Security"],
    ["Software Engineer, Applications", "Software"],
  ];
  for (const [title, want] of cases) assert.equal(classifyFamily(title), want, title);
});

test("strict companies need a software signal", () => {
  assert.equal(classifyFamily("Senior Systems Engineer, Space Imaging", null, { strict: true }), null);
  assert.equal(classifyFamily("Staff Engineer", null, { strict: true }), null);
  assert.equal(classifyFamily("Senior Software Engineer, Autonomy", null, { strict: true }), "Embedded");
  assert.equal(classifyFamily("Perception Engineer", null, { strict: true }), "ML / AI");
});

test("levels", () => {
  assert.equal(classifyLevel("Software Engineer Intern", null), "Intern");
  assert.equal(classifyLevel("Software Engineer (New Grad 2027)", null), "New grad");
  assert.equal(classifyLevel("Software Engineer I", null), "New grad");
  assert.equal(classifyLevel("Software Engineer II", null), "Mid");
  assert.equal(classifyLevel("Sr. Software Engineer", null), "Senior");
  assert.equal(classifyLevel("Staff Engineer", null), "Staff+");
  assert.equal(classifyLevel("Principal Engineer", null), "Staff+");
  assert.equal(classifyLevel("Backend Engineer", 6), "Senior");
  assert.equal(classifyLevel("Backend Engineer", 2), "Mid");
});

test("years of experience", () => {
  assert.deepEqual(readYoe("You have 5+ years of experience building APIs"), { label: "5+ yrs", min: 5 });
  assert.deepEqual(readYoe("3-5 years of professional software experience"), { label: "3–5 yrs", min: 3 });
  assert.deepEqual(readYoe("We were founded 10 years ago"), { label: "", min: null });
  assert.deepEqual(readYoe("5+ years building distributed systems"), { label: "5+ yrs", min: 5 });
  assert.deepEqual(readYoe("2+ years in backend development"), { label: "2+ yrs", min: 2 });
  assert.deepEqual(readYoe("4 years of hands-on Go experience"), { label: "4+ yrs", min: 4 });
  assert.deepEqual(readYoe("Join our platform team. You have 5+ years of experience delivering software to enterprise customers."), { label: "5+ yrs", min: 5 });
  assert.deepEqual(readYoe("Ideally you have been working for 3+ years in a startup."), { label: "3+ yrs", min: 3 });
});

test("years of experience: company history and odd numbers are ignored", () => {
  const none = { label: "", min: null };
  assert.deepEqual(readYoe("Appian has been building software for 25+ years in the market."), none);
  assert.deepEqual(readYoe("For over 20 years, our team has been building great products."), none);
  assert.deepEqual(readYoe("With 30 years of experience helping customers, we lead the market."), none);
  assert.deepEqual(readYoe("The ideal candidate has 5+ years of experience."), { label: "5+ yrs", min: 5 }, "a person, not the company");
  assert.deepEqual(readYoe("We have 12 years of experience serving banks."), none);
  assert.deepEqual(readYoe("We've been in business for 15 years in business."), none);
  assert.deepEqual(readYoe("Requires 20+ years of experience."), none, "over 15 is suspect");
  // The company line is skipped and the real requirement further down is kept.
  assert.deepEqual(
    readYoe("Appian has been a leader for 25+ years in the industry. What you need: 3-5 years of professional software experience."),
    { label: "3–5 yrs", min: 3 },
  );
});

test("pay from text", () => {
  assert.deepEqual(readPay("The range is $180,000 - $220,000 USD per year."), [180, 220]);
  assert.deepEqual(readPay("Base: $150K–$190K"), [150, 190]);
  assert.deepEqual(readPay("The expected base salary ranges for this position are: 187,500 USD – 364,000 USD for Level 4; and 232,500 USD – 442,000 USD for Level 5."), [188, 442]);
  assert.deepEqual(readPay("Zone A: $200,000—$240,000. Zone B: $180,000—$216,000."), [180, 240]);
  assert.equal(readPay("Pay: $45 - $60 per hour"), null);
  assert.equal(readPay("CA$140,000 - CA$170,000 CAD"), null);
  assert.equal(readPay("We raised $100M"), null);
});

// Real postings that listed several bands (Dec 2026).
test("pay: base over OTE", () => {
  // Fivetran
  assert.deepEqual(readPay("Pay Range$151,351—$189,189 USDOTE (On Target Earning)$302,702—$378,378 USD Perks and Benefits"), [151, 189]);
  // Braze
  assert.deepEqual(readPay("the pay range for this position at the start of employment is expected to be between $123,000 and $184,000/year with an expected On Target Earnings (OTE) between $312,000 and $362,000/year"), [123, 184]);
  // Asana: OTE first, then base
  assert.deepEqual(readPay("For this role, the On-Target Earnings (OTE) range is $290,000 - $330,000. The total OTE includes a base salary range of $203,000 -$231,000 and performance-based sales incentive pay"), [203, 231]);
  // Nextdoor
  assert.deepEqual(readPay("The budgeted OTE inclusive of base + commission is in the range of $110,000 - $135,000 (base salary of $77,000 - $94,500) on an annualized basis"), [77, 95]);
  // Elastic: base, target variable, OTE
  assert.deepEqual(readPay("The typical starting salary range for this role is:$212,400—$336,000 USDThe typical starting Target Variable range for this role is:$141,600—$223,900 USDThe typical starting On-Target Earnings (OTE) range for this role is:$354,000—$559,900 USD"), [212, 336]);
  // OTE only (sales roles that list one number): keep it
  assert.deepEqual(readPay("Annual Salary: $290,000—$380,000 USD. For sales roles, the range provided is the role's On Target Earnings"), [290, 380]);
});

test("pay: band for the job's location", () => {
  const robinhood = "Base Pay Range:Zone 1 (Menlo Park, CA; New York, NY; Bellevue, WA; Washington, DC)$85,000—$100,000 USDZone 2 (Denver, CO; Westlake, TX; Chicago, IL)$75,000—$88,000 USDZone 3 (Lake Mary, FL; Clearwater, FL; Gainesville, FL)$66,000—$78,000 USDClick here";
  assert.deepEqual(readPay(robinhood, ["Menlo Park, CA"]), [85, 100]);
  assert.deepEqual(readPay(robinhood, ["Denver, CO"]), [75, 88]);
  assert.deepEqual(readPay(robinhood, ["Remote, US"]), [66, 100]); // no match: whole span
  const twitch = "US, WA, Seattle - Annually$184,500—$249,600 USDUS, CA, San Francisco - Annually$203,000—$274,600 USDUS, NY, New York - Annually$203,000—$274,600 USDUS, CA, Los Angeles - Annually$184,500—$249,600 USDTwitch is";
  assert.deepEqual(readPay(twitch, ["Los Angeles, CA"]), [185, 250]);
  assert.deepEqual(readPay(twitch, ["San Francisco, CA"]), [203, 275]);
  // Labels after the band
  const carta = "range for this role is: $158,000 - $187,000 in Hamilton Township, NJ, Denver, CO, Dallas, Texas $149,000 - $176,000 in Sandy, UT We are hiring";
  assert.deepEqual(readPay(carta, ["Sandy, UT"]), [149, 176]);
  assert.deepEqual(readPay(carta, ["Denver, CO"]), [158, 187]);
  const cloudflare = "For San Francisco Bay Area based hires: Estimated annual salary of $165,000 - $205,000. For New York based hires: Estimated annual salary of $158,000 - $195,000. Equity";
  assert.deepEqual(readPay(cloudflare, ["New York, NY"]), [158, 195]);
  assert.deepEqual(readPay(cloudflare, ["Palo Alto, CA"]), [165, 205]);
});

test("pay: numbers that aren't pay or aren't USD", () => {
  // Samsara: deal size
  assert.deepEqual(readPay("Typical sales will be $20k to $100k, and involve POCs. The salary range for this role is $152,000 - $190,000"), [152, 190]);
  // Tailscale: Canadian band glued to the next heading
  assert.deepEqual(readPay("US Pay Range$74,000—$109,000 USDCAN Pay Range$99,160—$146,060 CADWhat We Offer"), [74, 109]);
  assert.equal(readPay("The salary range for this role is $150,000 - $170,000 cad."), null);
  // Gusto: CAD band for Toronto
  assert.deepEqual(readPay("is $170,510 to $205,600 USD for Denver, Atlanta metro areas and $200,600 to $241,000 USD for San Francisco & New York and $154,700 to $187,000 CAD for Toronto."), [171, 241]);
});

test("work setting", () => {
  assert.equal(classifySetting(null, ["Remote - US"], ""), "Remote");
  assert.equal(classifySetting(null, ["New York, NY"], "We are hybrid, 3 days a week in office."), "Hybrid");
  assert.equal(classifySetting(null, ["Austin, TX"], ""), "Onsite");
  assert.equal(classifySetting("Remote", ["Austin, TX"], ""), "Remote");
});

test("pay: Ashby tiers pick the job's location", async () => {
  const { ashbyPay } = await import("../lib/server/ats/ashby");
  const tier = (title: string, lo: number, hi: number) => ({ title, components: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "USD", minValue: lo, maxValue: hi }] });
  const job = { id: "1", title: "Engineer", jobUrl: "x", compensation: { compensationTiers: [tier("San Francisco, Seattle or New York", 207000, 285000), tier("Zone A", 186300, 256500), tier("Zone B", 165400, 228000)] } };
  assert.deepEqual(ashbyPay(job, ["San Francisco"]), [207, 285]);
  assert.deepEqual(ashbyPay(job, ["US - Remote"]), [165, 285]);
});

test("companies whose titles are mostly bare Engineer titles go strict", () => {
  const aecom = ["Rail Crossing Engineer", "Project Engineer", "Lead Engineer", "Engineer Diver", "Senior Owner's Engineer", "Software Developer"];
  assert.equal(mostlyNonSoftwareTitles(aecom), true);
  const startup = ["Software Engineer", "Backend Engineer", "Founding Engineer", "Platform Engineer", "ML Engineer", "Product Engineer"];
  assert.equal(mostlyNonSoftwareTitles(startup), false);
  // Too few titles to judge.
  assert.equal(mostlyNonSoftwareTitles(["Engineer", "Lead Engineer"]), false);
  // The same title many times counts once.
  assert.equal(mostlyNonSoftwareTitles([...Array(20)].map(() => "Rail Crossing Engineer").concat(["Software Engineer", "Backend Engineer", "Data Engineer", "Frontend Engineer"])), false);
});
