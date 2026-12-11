import assert from "node:assert/strict";
import { test } from "node:test";
import { companyStats, placeName, trendFrom, type CompanyJob } from "../lib/company-stats";
import { SAMPLE } from "../lib/sample-data";

const job = (over: Partial<CompanyJob>): CompanyJob => ({ ...SAMPLE[0], locations: [], ...over });

test("placeName drops the country and remote", () => {
  assert.equal(placeName("San Francisco, CA, United States"), "San Francisco, CA");
  assert.equal(placeName("New York, NY (US)"), "New York, NY");
  assert.equal(placeName("Remote - US"), null);
  assert.equal(placeName("United States"), "Anywhere in the US");
  assert.equal(placeName("  "), null);
});

test("companyStats counts settings, places, visa and pay by level", () => {
  const jobs = [
    job({ id: 1, level: "Senior", pay: [180, 220], setting: "Remote", locations: ["Remote - US"], postedHoursAgo: 5, visa: "yes" }),
    job({ id: 2, level: "Senior", pay: [200, 260], setting: "Hybrid", locations: ["Seattle, WA", "New York, NY, USA"], postedHoursAgo: 200 }),
    job({ id: 3, level: "Senior", pay: [190, 240], setting: "Onsite", locations: ["Seattle, WA"], postedHoursAgo: 800, visa: "no" }),
    job({ id: 4, level: "Mid", pay: [150, 180], setting: "Onsite", locations: ["Seattle, WA, United States"], postedHoursAgo: 1 }),
  ];
  const s = companyStats(jobs);
  assert.equal(s.open, 4);
  assert.equal(s.new7, 2);
  assert.equal(s.new30, 3);
  assert.deepEqual(s.settings, { Remote: 1, Hybrid: 1, Onsite: 2 });
  assert.deepEqual(s.places[0], { name: "Seattle, WA", jobs: 3 });
  assert.deepEqual(s.places[1], { name: "New York, NY", jobs: 1 });
  // Mid has only one job with pay: not enough for a range.
  assert.deepEqual(s.pay, [{ level: "Senior", low: 190, high: 240, jobs: 3 }]);
  assert.equal(s.payListed, 4);
  assert.equal(s.visaYes, 1);
  assert.equal(s.visaNo, 1);
});

test("trendFrom compares with the snapshot nearest 30 days ago, never under 7 days", () => {
  const now = Date.UTC(2026, 11, 10);
  const day = (d: number) => new Date(now - d * 86_400_000);
  assert.equal(trendFrom([{ day: day(3), open: 10 }], 20, now), null);
  assert.deepEqual(trendFrom([{ day: day(40), open: 5 }, { day: day(29), open: 12 }, { day: day(10), open: 30 }], 20, now), { then: 12, daysAgo: 29, change: 8 });
});
