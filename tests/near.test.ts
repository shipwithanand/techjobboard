import assert from "node:assert/strict";
import { test } from "node:test";
import { describeFilters, emptyFilters } from "../lib/filters";
import { fromSearchParams, toSearchParams } from "../lib/search-params";
import { statesFor } from "../lib/server/us-states";

test("statesFor reads US states from job locations", () => {
  assert.deepEqual(statesFor(["Austin, TX"]), ["TX"]);
  assert.deepEqual(statesFor(["Hybrid - Dallas, Texas"]), ["TX"]);
  assert.deepEqual(statesFor(["US-TX-Austin"]), ["TX"]);
  assert.deepEqual(statesFor(["Remote - TX"]), ["TX"]);
  assert.deepEqual(statesFor(["Seattle"]), ["WA"]);
  assert.deepEqual(statesFor(["Washington, DC"]), ["DC"]);
  assert.deepEqual(statesFor(["New York, NY", "San Francisco, CA", "Austin, TX", "Brooklyn, NY"]), ["CA", "NY", "TX"]);
  assert.deepEqual(statesFor(["Remote - US"]), []);
  assert.deepEqual(statesFor(["Remote"]), []);
  assert.deepEqual(statesFor(["Toronto, ON"]), []);
});

test("state filter goes through the URL and drops unknown codes", () => {
  const p = toSearchParams({ ...emptyFilters(), state: "TX" }, [], "new", 30);
  assert.equal(p.get("state"), "TX");
  assert.equal(fromSearchParams(p).filters.state, "TX");
  assert.equal(fromSearchParams(new URLSearchParams("state=tx")).filters.state, "TX");
  assert.equal(fromSearchParams(new URLSearchParams("state=ZZ")).filters.state, "");
});

test("describeFilters names the state, and reads Near me + Remote as either", () => {
  assert.equal(describeFilters({ ...emptyFilters(), state: "TX" }), "In Texas");
  assert.equal(describeFilters({ ...emptyFilters(), state: "TX", setting: "Remote" }), "In Texas or remote");
});
