import assert from "node:assert/strict";
import { test } from "node:test";
import { utcClock } from "../lib/no-track";

test("no-track: browsers on a UTC clock aren't counted; local US time zones are", () => {
  for (const tz of ["UTC", "Etc/UTC", "Etc/GMT", "GMT", "Etc/Universal", "Zulu", "Etc/GMT+0"]) assert.ok(utcClock(tz), tz);
  for (const tz of ["America/Chicago", "America/New_York", "America/Los_Angeles", "Europe/London", "Etc/GMT+5", "", undefined]) assert.ok(!utcClock(tz), String(tz));
});
