import assert from "node:assert/strict";
import { test } from "node:test";
import { descriptionBlocks } from "../lib/description";

test("headings, known bullets and paragraphs come back", () => {
  const text = [
    "Acme builds payment software for small shops.",
    "What you'll do",
    "Build and run the Go services that move money",
    "Join the on-call rotation one week in six",
    "Requirements:",
    "5+ years of experience building backend systems",
    "Strong PostgreSQL skills",
    "We offer great benefits and a friendly team that ships every week.",
  ].join("\n");
  const b = descriptionBlocks(text, ["Build and run the Go services that move money", "Join the on-call rotation one week in six", "5+ years of experience building backend systems"]);
  assert.deepEqual(b.map((x) => x.kind), ["p", "h", "ul", "h", "ul", "p"]);
  assert.equal((b[1] as { text: string }).text, "What you'll do");
  assert.equal((b[3] as { text: string }).text, "Requirements");
  // "Strong PostgreSQL skills" was not saved as a bullet but reads like one after a list.
  assert.deepEqual((b[4] as { items: string[] }).items, ["5+ years of experience building backend systems", "Strong PostgreSQL skills"]);
});

test("bullet characters make lists; a long sentence is never a heading", () => {
  const b = descriptionBlocks("• Ship features\n• Fix bugs\nThis is a long paragraph that ends in a colon but is far too long to be a heading at all, really:");
  assert.deepEqual(b.map((x) => x.kind), ["ul", "p"]);
});

test("a heading with nothing after it is dropped", () => {
  assert.deepEqual(descriptionBlocks("Intro text here.\nBenefits:").map((x) => x.kind), ["p"]);
});

test("saved bullets cut at 300 characters still match the full line", () => {
  const long = "Design and build ".repeat(30).trim();
  const b = descriptionBlocks(long, [long.slice(0, 297) + "…"]);
  assert.equal(b[0].kind, "ul");
});

test("summary sentences never start mid-word, and long ones are cut at a word", async () => {
  const { roleSentences } = await import("../lib/server/jobs");
  const d = "Under general direction, the Senior IS Programmer Analyst works with users and other team members to clarify and modify system requirements; analyzes, designs, writes, documents, and maintains computer application source code in one or more programming languages, generally in a mainframe or other centralized data processing facility. ESSENTIAL TASKS & DUTIES According to Civil Service Commission Rule 109, the duties listed are examples.";
  const s = roleSentences(d, "City and County of San Francisco");
  assert.ok(s[0].startsWith("Under general direction"));
  assert.ok(s[0].endsWith("…") && s[0].length <= 301);
  assert.ok(s[1].startsWith("According to Civil Service"));
});
