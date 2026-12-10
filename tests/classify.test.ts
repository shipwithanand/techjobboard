import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyFamily, classifyLevel, classifySetting, readPay, readYoe } from "../lib/server/classify";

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

test("work setting", () => {
  assert.equal(classifySetting(null, ["Remote - US"], ""), "Remote");
  assert.equal(classifySetting(null, ["New York, NY"], "We are hybrid, 3 days a week in office."), "Hybrid");
  assert.equal(classifySetting(null, ["Austin, TX"], ""), "Onsite");
  assert.equal(classifySetting("Remote", ["Austin, TX"], ""), "Remote");
});
