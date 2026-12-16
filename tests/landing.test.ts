import assert from "node:assert/strict";
import { test } from "node:test";
import { allLandings, CITIES, landingPath, landingSearchHref, landingTitle, parseLanding } from "../lib/landing";

test("landing addresses round-trip", () => {
  const all = allLandings();
  assert.equal(new Set(all.map((l) => l.slug)).size, all.length, "slugs are unique");
  for (const l of all) {
    const p = parseLanding(l.slug);
    assert.ok(p, l.slug);
    assert.equal(landingPath(p), `/${l.slug}`);
  }
});

test("landing addresses that don't name a page", () => {
  for (const s of ["jobs", "react", "react-jobs-in-mars", "remote-react-jobs-in-austin-tx", "cobol-jobs", "48213-stripe-engineer", "search", "companies",
    "senior-jobs", "mid-python-jobs", "senior-python-jobs-in-austin-tx", "senior-remote-python-jobs"]) {
    assert.equal(parseLanding(s), null, s);
  }
});

test("landing titles", () => {
  const t = (s: string) => landingTitle(parseLanding(s)!);
  assert.equal(t("tech-jobs"), "Software and tech jobs");
  assert.equal(t("remote-tech-jobs"), "Remote software and tech jobs");
  assert.equal(t("remote-react-jobs"), "Remote React jobs");
  assert.equal(t("remote-backend-engineer-jobs"), "Remote backend engineer jobs");
  assert.equal(t("backend-engineer-jobs-in-austin-tx"), "Backend engineer jobs in Austin, TX");
  assert.equal(t("golang-jobs-in-new-york-ny"), "Go jobs in New York, NY");
  assert.equal(t("tech-jobs-in-seattle-wa"), "Software and tech jobs in Seattle, WA");
  assert.equal(t("remote-devops-sre-jobs"), "Remote DevOps, SRE and infrastructure jobs");
  assert.equal(t("remote-qa-engineer-jobs"), "Remote QA and test engineer jobs");
  assert.equal(t("remote-machine-learning-engineer-jobs"), "Remote machine learning and AI engineer jobs");
  assert.equal(t("senior-golang-jobs"), "Senior Go jobs");
  assert.equal(t("remote-senior-python-jobs"), "Remote senior Python jobs");
  assert.equal(t("entry-level-software-engineer-jobs"), "Entry-level software engineer jobs");
  assert.equal(t("intern-tech-jobs"), "Software and tech internships");
  assert.equal(t("remote-intern-python-jobs"), "Remote Python internships");
  assert.equal(t("staff-backend-engineer-jobs-in-seattle-wa"), "Staff and principal backend engineer jobs in Seattle, WA");
  assert.equal(t("senior-tech-jobs-in-austin-tx"), "Senior software and tech jobs in Austin, TX");
});

test("level pages", () => {
  const all = allLandings();
  assert.ok(all.some((l) => l.slug === "senior-golang-jobs"));
  assert.ok(!all.some((l) => l.level && l.city && l.subject.kind === "skill"), "no skill + level + city pages");
  assert.equal(landingSearchHref(parseLanding("remote-senior-python-jobs")!), "/search?level=Senior&setting=Remote&include=Python");
});

test("landing pages open the matching search", () => {
  assert.equal(landingSearchHref(parseLanding("remote-react-jobs")!), "/search?setting=Remote&include=React");
  assert.match(landingSearchHref(parseLanding("backend-engineer-jobs-in-austin-tx")!), /family=Backend/);
  assert.match(landingSearchHref(parseLanding("backend-engineer-jobs-in-austin-tx")!), /q=Austin/);
});

test("city patterns", () => {
  const re = (slug: string) => new RegExp(CITIES.find((c) => c.slug === slug)!.re.replace(/\\[mM]/g, "\\b"), "i");
  assert.ok(re("new-york-ny").test("New York, NY"));
  assert.ok(re("new-york-ny").test("NYC"));
  assert.ok(re("washington-dc").test("Washington, DC"));
  assert.ok(!re("washington-dc").test("Seattle, Washington"));
  assert.ok(re("portland-or").test("Portland, OR"));
  assert.ok(!re("portland-or").test("Portland, ME"));
  assert.ok(re("arlington-va").test("Arlington, Virginia"));
  assert.ok(!re("arlington-va").test("Arlington, TX"));
});
