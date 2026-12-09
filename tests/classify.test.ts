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
  ];
  for (const [title, want] of cases) assert.equal(classifyFamily(title), want, title);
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
});

test("pay from text", () => {
  assert.deepEqual(readPay("The range is $180,000 - $220,000 USD per year."), [180, 220]);
  assert.deepEqual(readPay("Base: $150K–$190K"), [150, 190]);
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
