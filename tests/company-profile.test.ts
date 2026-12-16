import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanArticles,
  freshNews,
  hqText,
  newsKey,
  newsQuery,
  sizeBand,
  tidyNewsReading,
  tidyProfileReading,
  wikidataFacts,
  type RawArticle,
} from "../lib/company-profile";

const NOW = Date.UTC(2026, 11, 15, 12);
const gd = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const art = (title: string, daysAgo: number, extra: Partial<RawArticle> = {}): RawArticle => ({
  url: `https://www.reuters.com/${encodeURIComponent(title)}`,
  title,
  domain: "www.reuters.com",
  seendate: gd(daysAgo),
  language: "English",
  ...extra,
});

test("sizeBand rounds head counts into bands", () => {
  assert.equal(sizeBand(null), null);
  assert.equal(sizeBand(0), null);
  assert.equal(sizeBand(1_500_000), "10,000+");
  assert.ok(sizeBand(300));
});

test("hqText shortens US states and keeps other countries", () => {
  assert.equal(hqText("Seattle", "Washington", "United States"), "Seattle, WA");
  assert.equal(hqText("London", null, "United Kingdom"), "London, United Kingdom");
  assert.equal(hqText("Austin", null, "United States of America"), "Austin");
  assert.equal(hqText(null, "Texas"), null);
});

test("wikidataFacts reads the first item's founding year, HQ, size and ticker", () => {
  const item = { value: "http://www.wikidata.org/entity/Q3884" };
  const f = wikidataFacts([
    { item, inception: { value: "1994-07-05T00:00:00Z" }, hqLabel: { value: "Seattle" }, stateLabel: { value: "Washington" }, employees: { value: "1525000" }, exchange: { value: "x" }, ticker: { value: "amzn" } },
    { item, hqLabel: { value: "Q123" } },
    { item: { value: "http://www.wikidata.org/entity/Q1" }, inception: { value: "1800-01-01T00:00:00Z" } },
  ]);
  assert.deepEqual(f, { wikidata: "Q3884", founded: 1994, hq: "Seattle, WA", size: "10,000+", ownership: "Public", ticker: "AMZN" });
  assert.equal(wikidataFacts([]), null);
});

test("cleanArticles drops old, non-English, short and repeated stories, newest first", () => {
  const out = cleanArticles(
    [
      art("Amazon taps AI startup for up to $100 million deal", 12),
      art("Amazon taps AI startup for up to $100 million deal, sources say", 11, { url: "https://other.com/a" }),
      art("Amazon testing four-legged delivery robots in Austin", 7),
      art("Amazon news from long ago that should not show", 90),
      art("Amazon noticia en español sobre robots y más", 2, { language: "Spanish" }),
      art("Short", 1),
    ],
    NOW,
  );
  // The first copy of a story is kept (the news index lists newest first).
  assert.deepEqual(out.map((a) => a.title), ["Amazon testing four-legged delivery robots in Austin", "Amazon taps AI startup for up to $100 million deal"]);
});

test("newsQuery quotes the name without Inc. and the like", () => {
  assert.equal(newsQuery("Datadog, Inc."), '"Datadog" sourcelang:english');
  assert.equal(newsQuery("Scale AI"), '"Scale AI" sourcelang:english');
});

test("newsKey ignores order", () => {
  assert.equal(newsKey(["b", "a"]), newsKey(["a", "b"]));
});

test("tidyProfileReading trims and checks what the AI returned", () => {
  const r = tidyProfileReading({
    tagline: "  Online store,   cloud and devices ",
    about: "Amazon runs a huge online store and AWS.",
    known_for: ["AWS", "AWS", "Prime", ""],
    category: "Not a category",
    founded: 3000,
    employees: "-5",
    perks: ["401(k) match"],
  });
  assert.equal(r.tagline, "Online store, cloud and devices");
  assert.deepEqual(r.knownFor, ["AWS", "Prime"]);
  assert.equal(r.category, null);
  assert.equal(r.founded, null);
  assert.equal(r.employees, null);
  assert.equal(r.customers, null);
  assert.equal(tidyProfileReading({ category: "AI" }).category, "AI");
});

test("tidyNewsReading keeps only stories about the company, with known topics and themes", () => {
  const articles = cleanArticles([art("Amazon testing four-legged delivery robots in Austin", 7), art("Chief Raoni speaks about the Amazon rainforest", 3)], NOW);
  const r = tidyNewsReading(
    {
      items: [
        { n: 1, about_company: false, topic: "Policy" },
        { n: 2, about_company: true, topic: "Robots!" },
        { n: 9, about_company: true, topic: "AI" },
      ],
      themes: [{ kind: "Betting on", line: "Delivery robots" }, { kind: "Unknown", line: "x" }],
    },
    articles,
  );
  assert.equal(r.news.length, 1);
  assert.equal(r.news[0].title, "Amazon testing four-legged delivery robots in Austin");
  assert.equal(r.news[0].source, "reuters.com");
  assert.equal(r.news[0].topic, "Other");
  assert.deepEqual(r.themes, [{ kind: "Betting on", line: "Delivery robots" }]);

  const none = tidyNewsReading({ items: [{ n: 1, about_company: false }], themes: [{ kind: "Watch", line: "x" }] }, articles);
  assert.deepEqual(none, { news: [], themes: [] });
});

test("freshNews hides news older than 60 days and their themes", () => {
  const old = { title: "t", source: "s", url: "u", date: new Date(NOW - 70 * 86_400_000).toISOString(), topic: "Other" as const };
  assert.deepEqual(freshNews({ news: [old], themes: [{ kind: "Watch", line: "x" }] }, NOW), { news: [], themes: [] });
});

test("hnArticles keeps linked stories whose title names the company", async () => {
  const { hnArticles, hnQuery } = await import("../lib/company-profile");
  assert.equal(hnQuery("Datadog, Inc."), '"Datadog"');
  const t = Math.floor(NOW / 1000) - 3600;
  const out = hnArticles(
    [
      { title: "Stripe launches a new payments API", url: "https://stripe.com/blog/x", created_at_i: t },
      { title: "Ask HN: Is Stripe hiring?", url: null, created_at_i: t },
      { title: "Stripes are back in fashion", url: "https://example.com/s", created_at_i: t },
      { title: "Stripe's Q3 numbers", url: "not a url", created_at_i: t },
    ],
    "Stripe",
  );
  assert.deepEqual(out.map((a) => a.domain), ["stripe.com"]);
  assert.equal(cleanArticles(out, NOW).length, 1);
});
