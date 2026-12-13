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
  for (const s of ["jobs", "react", "react-jobs-in-mars", "remote-react-jobs-in-austin-tx", "cobol-jobs", "48213-stripe-engineer", "search", "companies"]) {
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
