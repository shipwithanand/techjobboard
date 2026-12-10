import assert from "node:assert/strict";
import { test } from "node:test";
import { looksLikeSpam, parseFeedback } from "../lib/feedback";

test("a normal note is accepted and trimmed", () => {
  const r = parseFeedback({ kind: "idea", message: "  Add a 4-day week filter \r\n", email: " a@b.co ", page: "/search?q=go" });
  assert.deepEqual(r, { ok: true, value: { kind: "idea", message: "Add a 4-day week filter", email: "a@b.co", page: "/search?q=go" } });
});

test("bad input is refused with a reason", () => {
  assert.equal(parseFeedback({ kind: "rant", message: "hello" }).ok, false);
  assert.equal(parseFeedback({ kind: "idea", message: " a " }).ok, false);
  assert.equal(parseFeedback({ kind: "idea", message: "x".repeat(2001) }).ok, false);
  assert.equal(parseFeedback({ kind: "idea", message: "hello", email: "not-an-email" }).ok, false);
  assert.equal(parseFeedback(null).ok, false);
});

test("email is optional and the page must be a path on our site", () => {
  const r = parseFeedback({ kind: "other", message: "hi there", email: "", page: "https://evil.example" });
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.email, null);
    assert.equal(r.value.page, null);
  }
});

test("link-stuffed notes count as spam", () => {
  assert.equal(looksLikeSpam("see https://a.com"), false);
  assert.equal(looksLikeSpam("https://a.com https://b.com http://c.com https://d.com"), true);
});
