import assert from "node:assert/strict";
import { test } from "node:test";
import { digestSubject, renderDigest } from "../lib/alert-email";
import { checkEmailToken, emailToken, isDue, lastSlot } from "../lib/server/alerts";
import { sampleDigest } from "../lib/alert-email-sample";

const sample = sampleDigest("https://techjobboard.dev");

process.env.BETTER_AUTH_SECRET ??= "test-secret";

test("subject names the count and first companies", () => {
  assert.equal(digestSubject(sample), "10 new jobs for your alerts: Stripe, Ramp and more");
  const one = { ...sample, sections: [sample.sections[1]] };
  assert.equal(digestSubject(one), '2 new jobs for "New grad, NYC": Datadog, Ramp');
});

test("html escapes alert names and has the unsubscribe link", () => {
  const d = { ...sample, sections: [{ ...sample.sections[0], alertName: "<b>x</b>" }] };
  const { html, text } = renderDigest(d);
  assert.ok(!html.includes("<b>x</b>"));
  assert.ok(html.includes(sample.unsubscribeUrl));
  assert.ok(html.includes("/api/logo?d=stripe.com"));
  assert.ok(!/background:/.test(html), "Gmail drops the background shorthand");
  assert.ok(text.includes(sample.sections[0].jobs[0].url));
});

test("daily slot is 7:00 AM Eastern, in winter and summer", () => {
  assert.equal(lastSlot("Daily digest", new Date("2026-12-10T13:00:00Z")).toISOString(), "2026-12-10T12:00:00.000Z");
  assert.equal(lastSlot("Daily digest", new Date("2026-12-10T11:00:00Z")).toISOString(), "2026-12-09T12:00:00.000Z");
  assert.equal(lastSlot("Daily digest", new Date("2026-07-10T12:30:00Z")).toISOString(), "2026-07-10T11:00:00.000Z");
});

test("weekly slot is Monday 7:00 AM Eastern", () => {
  // Thu Dec 10 2026 -> Mon Dec 7.
  assert.equal(lastSlot("Weekly", new Date("2026-12-10T15:00:00Z")).toISOString(), "2026-12-07T12:00:00.000Z");
  // Mon Dec 7, 6 AM Eastern -> previous Monday.
  assert.equal(lastSlot("Weekly", new Date("2026-12-07T11:00:00Z")).toISOString(), "2026-11-30T12:00:00.000Z");
});

test("isDue: daily once a day, instant always", () => {
  const now = new Date("2026-12-10T12:20:00Z");
  assert.equal(isDue("Daily digest", new Date("2026-12-09T12:20:00Z"), new Date(0), now), true);
  assert.equal(isDue("Daily digest", new Date("2026-12-10T12:05:00Z"), new Date(0), now), false);
  assert.equal(isDue("Daily digest", null, new Date("2026-12-10T12:10:00Z"), now), false);
  assert.equal(isDue("Instant", new Date(), new Date(0), now), true);
});

test("email tokens check out only for their user", () => {
  const t = emailToken("user-1");
  assert.equal(checkEmailToken("user-1", t), true);
  assert.equal(checkEmailToken("user-2", t), false);
  assert.equal(checkEmailToken("user-1", t.slice(1)), false);
});
