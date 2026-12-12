import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmAlertEmail, normEmail } from "../lib/guest-alert-email";

process.env.BETTER_AUTH_SECRET ??= "test-secret";

test("emails are trimmed, lower-cased and checked", () => {
  assert.equal(normEmail("  Dana@Gmail.COM "), "dana@gmail.com");
  assert.equal(normEmail("dana@gmail"), null);
  assert.equal(normEmail("da na@gmail.com"), null);
  assert.equal(normEmail("<x>@a.co"), null);
  assert.equal(normEmail(42), null);
  assert.equal(normEmail(`${"a".repeat(250)}@b.co`), null);
});

test("confirm email has the link, the alert and escapes it", () => {
  const e = confirmAlertEmail({ confirmUrl: "https://techjobboard.dev/alerts/confirm?a=1&t=x", siteUrl: "https://techjobboard.dev", alertName: '<b>"go"</b> · Remote', summary: '"go" · Remote', frequency: "Weekly" });
  assert.match(e.subject, /^Confirm your job alert: /);
  assert.match(e.html, /alerts\/confirm\?a=1&#38;t=x/);
  assert.doesNotMatch(e.html, /<b>"go"/);
  assert.match(e.text, /Turn it on: https:\/\/techjobboard\.dev\/alerts\/confirm\?a=1&t=x/);
  assert.match(e.text, /Monday/);
  assert.match(e.text, /ignore it/);
});

test("browser keys and confirm tokens are signed per alert and not interchangeable", async () => {
  const g = await import("../lib/server/guest-alerts");
  const k = g.browserKey("a1");
  assert.ok(g.checkBrowserKey("a1", k));
  assert.ok(!g.checkBrowserKey("a2", k));
  assert.ok(!g.checkBrowserKey("a1", g.confirmToken("a1")));
  assert.ok(g.checkConfirmToken("a1", g.confirmToken("a1")));
  assert.ok(!g.checkConfirmToken("a1", "nope"));
  assert.ok(!g.checkBrowserKey("a1", undefined));
});
