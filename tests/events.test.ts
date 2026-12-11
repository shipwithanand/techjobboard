import assert from "node:assert/strict";
import { test } from "node:test";
import { emailLink, searchSummary } from "../lib/events";

test("search summaries are one short line", () => {
  assert.equal(searchSummary('  "rust"  \n · Remote '), '"rust" · Remote');
  assert.equal(searchSummary("x".repeat(500)).length, 160);
});

test("alert email links are tagged for PostHog and keep the page's own query", () => {
  const u = new URL(emailLink("https://techjobboard.dev", "/search?q=go&level=Senior", "search"));
  assert.equal(u.origin + u.pathname, "https://techjobboard.dev/search");
  assert.equal(u.searchParams.get("q"), "go");
  assert.equal(u.searchParams.get("level"), "Senior");
  assert.equal(u.searchParams.get("utm_source"), "alert_email");
  assert.equal(u.searchParams.get("utm_content"), "search");
  assert.equal(new URL(emailLink("https://techjobboard.dev", "/jobs/12-acme-dev", "job")).pathname, "/jobs/12-acme-dev");
});
