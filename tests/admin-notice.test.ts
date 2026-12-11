import assert from "node:assert/strict";
import { test } from "node:test";
import { adminNoticeEmail, signupMethod } from "../lib/admin-notice";

const at = new Date("2026-12-11T22:48:00Z");

test("sign-up notice names the person, method and count", () => {
  const e = adminNoticeEmail({ kind: "signup", email: "a@b.co", name: "Ada", method: "Google", userNumber: 12 }, at, "https://techjobboard.dev");
  assert.equal(e.subject, "New sign-up: a@b.co");
  assert.match(e.text, /Signed up with: Google/);
  assert.match(e.text, /Total accounts: 12/);
  assert.match(e.text, /When: Dec 11, 5:48 PM ET/);
  assert.doesNotMatch(e.text, /daily limit/);
});

test("alert notice lists criteria and escapes user text", () => {
  const e = adminNoticeEmail(
    { kind: "alert", email: "a@b.co", alerts: [{ name: "<b>Rust</b>\nremote", criteria: '"rust" · Remote', frequency: "Daily digest" }] },
    at,
    "https://techjobboard.dev",
    { signup: 2, alert: 1 },
  );
  assert.equal(e.subject, "New alert: <b>Rust</b> remote (a@b.co)");
  assert.doesNotMatch(e.html, /<b>Rust/);
  assert.match(e.text, /"rust" · Remote · Daily digest/);
  assert.match(e.text, /not emailed \(over the daily limit or a send error\): 2 sign-ups and 1 alert\./);
});

test("several alerts at first sign-in make one email", () => {
  const e = adminNoticeEmail(
    { kind: "alert", email: "a@b.co", fromFirstSignIn: true, alerts: [1, 2, 3].map((i) => ({ name: `A${i}`, criteria: "All tech jobs", frequency: "Weekly" })) },
    at,
    "https://techjobboard.dev",
  );
  assert.equal(e.subject, "3 new alerts (a@b.co)");
  assert.match(e.text, /first sign-in/);
});

test("sign-up method comes from the endpoint path", () => {
  assert.equal(signupMethod("/callback/:id"), "Email link");
  assert.equal(signupMethod("/callback/google"), "Google");
  assert.equal(signupMethod("/magic-link/verify"), "Email link");
  assert.equal(signupMethod(undefined), "Email link");
});
