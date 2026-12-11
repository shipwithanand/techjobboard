import { test } from "node:test";
import assert from "node:assert/strict";
import { trustLine } from "../lib/trust";

test("trust line: open days, live check, reposts", () => {
  assert.equal(trustLine({ postedHoursAgo: 5 * 24 + 3, checkedMinutesAgo: 40, reposts: 2 }), "Open 5 days · still live, checked 40 min ago · reposted twice");
  assert.equal(trustLine({ postedHoursAgo: 3, checkedMinutesAgo: 0, reposts: 0 }), "Posted today · still live, checked just now");
  assert.equal(trustLine({ postedHoursAgo: 30, checkedMinutesAgo: 130, reposts: 1 }), "Open 1 day · still live, checked 2 h ago · reposted once");
  assert.equal(trustLine({ postedHoursAgo: 24 * 100, checkedMinutesAgo: 10, reposts: 4 }), "Open 14 weeks · still live, checked 10 min ago · reposted 4 times");
});

test("trust line: closed jobs and ATS name", () => {
  assert.equal(trustLine({ postedHoursAgo: 24 * 9, checkedMinutesAgo: 180, closed: true }, "Greenhouse"), "Open 9 days · closed on Greenhouse 3 h ago");
  assert.equal(trustLine({ postedHoursAgo: 48, checkedMinutesAgo: 12 }, "Lever"), "Open 2 days · still live on Lever, checked 12 min ago");
});
