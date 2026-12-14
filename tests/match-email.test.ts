import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDigest, type Digest } from "../lib/alert-email";

const d: Digest = {
  kind: "matches",
  frequency: "Daily digest",
  sections: [
    {
      alertName: "Your top matches",
      summary: "Backend · Senior · Remote · $150k+",
      total: 2,
      searchUrl: "https://techjobboard.dev/for-you",
      jobs: [
        { url: "https://techjobboard.dev/jobs/1", title: "Backend Engineer", company: "Stripe", color: "#635bff", location: "Remote US", setting: "Remote", pay: [180, 220], postedHoursAgo: 3, match: 92 },
        { url: "https://techjobboard.dev/jobs/2", title: "Platform <Engineer>", company: "Ramp", color: "#000", location: "NYC", setting: "Hybrid", pay: null, postedHoursAgo: 20, match: 71 },
      ],
    },
  ],
  siteUrl: "https://techjobboard.dev",
  manageUrl: "https://techjobboard.dev/profile",
  unsubscribeUrl: "https://techjobboard.dev/api/email/matches?u=1&t=x",
  email: "a@b.co",
  dateLabel: "Saturday, Dec 12",
};

test("top-matches email: subject, match %, links, escaping", () => {
  const { subject, html, text } = renderDigest(d);
  assert.equal(subject, "Your top 2 matches today: Stripe, Ramp");
  assert.ok(html.includes("92% match") && html.includes("71% match"));
  assert.ok(html.includes("Your top 2 matches today"));
  assert.ok(html.includes("Stop these emails") && html.includes("/api/email/matches?u=1&#38;t=x"));
  assert.ok(!html.includes("<Engineer>"));
  assert.ok(text.includes("92% match") && text.includes("Stop these emails: https://techjobboard.dev/api/email/matches?u=1&t=x"));
});

test("alert emails are unchanged by the matches variant", () => {
  const alerts = renderDigest({ ...d, kind: undefined });
  assert.ok(alerts.subject.startsWith("2 new jobs for"));
  assert.ok(alerts.html.includes("Manage alerts"));
});
