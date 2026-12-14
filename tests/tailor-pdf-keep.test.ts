// "Your layout" for PDF resumes: the person's own PDF with only the words changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyAnswer } from "../lib/tailor/apply";
import { pdfBlocks } from "../lib/tailor/pdf-layout";
import { keepPagePdf, pdfFit } from "../lib/server/pdf-keep";
import type { Block, OutBlock } from "../lib/tailor/types";

const sidebar = () => new Uint8Array(readFileSync(new URL("./fixtures/resume-sidebar.pdf", import.meta.url)));

const EDITS: Record<string, string> = {
  "Backend engineer with five years of experience building web services and data pipelines for retail and fintech products.":
    "Backend engineer with five years building Java and Python microservices on AWS, with event-driven pipelines on Kafka.",
  "Built REST services in Java and Spring Boot that handle card refunds for 1,200 merchants.": "Designed Spring Boot microservices on AWS that process card refunds for 1,200 merchants.",
  "Wrote integration tests and set up CI checks for the payments team.": "Owned CI/CD with GitHub Actions and Docker for the payments team.",
  "PostgreSQL, Redis": "PostgreSQL, Redis, Kafka",
};

function tailored(blocks: Block[], edits: Record<string, string>): OutBlock[] {
  return blocks.map((b) => (edits[b.text] ? { ...b, was: b.text, text: edits[b.text], change: "reworded" } : { ...b, change: "same" }));
}

async function pageText(bytes: Uint8Array) {
  return (await pdfBlocks(bytes.slice())).map((b) => b.text);
}

test("gives each line a length budget and checks rewrites against its space", async () => {
  const bytes = sidebar();
  const blocks = await pdfBlocks(bytes.slice());
  const fit = await pdfFit(bytes, blocks);
  const summary = blocks.find((b) => b.text.startsWith("Backend engineer"))!;
  const skills = blocks.find((b) => b.text === "PostgreSQL, Redis")!;
  // Two full lines of 10.5pt text: room for about 130-150 letters.
  assert.ok(fit.budgets[summary.id] > 110 && fit.budgets[summary.id] < 170, `summary budget ${fit.budgets[summary.id]}`);
  assert.ok(fit.budgets[skills.id] >= skills.text.length, "a line's own words always fit");
  assert.equal(await fit.fits(skills.id, "PostgreSQL, Redis, Kafka"), true);
  assert.equal(await fit.fits(skills.id, "PostgreSQL, Redis, Kafka, Cassandra, DynamoDB, Elasticsearch"), false);
});

test("keeps the PDF's design and swaps only the rewritten words", async () => {
  const bytes = sidebar();
  const blocks = await pdfBlocks(bytes.slice());
  const r = await keepPagePdf(bytes, tailored(blocks, EDITS));
  assert.equal(r.placed, 4);
  assert.equal(r.missed, 0);
  const text = await pageText(r.bytes);
  for (const [was, now] of Object.entries(EDITS)) {
    assert.ok(text.includes(now), `has: ${now}`);
    assert.ok(!text.includes(was), `old words gone: ${was}`);
  }
  // Everything else reads exactly as before, in the same order.
  const before = (await pageText(bytes)).filter((t) => !EDITS[t]);
  assert.deepEqual(text.filter((t) => !Object.values(EDITS).includes(t)), before);

  // The navy sidebar is still there (the page itself is kept, not redrawn).
  const mupdf = await import("mupdf");
  const page = mupdf.Document.openDocument(r.bytes, "application/pdf").loadPage(0);
  const pix = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const px = pix.getPixels();
  const at = (x: number, y: number) => Array.from(px.slice((y * pix.getWidth() + x) * 3, (y * pix.getWidth() + x) * 3 + 3));
  const [r0, g0, b0] = at(5, 700);
  assert.ok(Math.abs(r0 - 31) < 3 && Math.abs(g0 - 58) < 3 && Math.abs(b0 - 95) < 3, `sidebar color kept (${r0},${g0},${b0})`);
  assert.equal(mupdf.Document.openDocument(r.bytes, "application/pdf").countPages(), 1);
});

test("a rewrite too long for its space keeps the old words", async () => {
  const bytes = sidebar();
  const blocks = await pdfBlocks(bytes.slice());
  const long = { "AWS, Docker": "AWS, Docker, Kubernetes, Terraform, Helm, Argo CD, Prometheus, Grafana" };
  const r = await keepPagePdf(bytes, tailored(blocks, long));
  assert.equal(r.missed, 1);
  assert.ok((await pageText(r.bytes)).includes("AWS, Docker"));
});

test("keep-layout tailoring adds and moves nothing", () => {
  const blocks: Block[] = [
    { id: "b0", kind: "role", text: "Engineer\t2020 – Now", style: { font: "", serif: false, size: 10, bold: true, italic: false, color: "", align: "left", caps: false } },
    { id: "b1", kind: "bullet", text: "Built things.", style: { font: "", serif: false, size: 10, bold: false, italic: false, color: "", align: "left", caps: false } },
    { id: "b2", kind: "bullet", text: "Fixed things.", style: { font: "", serif: false, size: 10, bold: false, italic: false, color: "", align: "left", caps: false } },
  ];
  const answer = { rewrites: [{ id: "b1", text: "Built Go services." }], additions: [{ after: "b2", text: "New bullet." }], moves: [{ id: "b2", before: "b1" }], keywords: [], cover_note: "" };
  const out = applyAnswer(blocks, answer, { keepLayout: true });
  assert.deepEqual(out.map((b) => b.text), ["Engineer\t2020 – Now", "Built Go services.", "Fixed things."]);
  assert.equal(applyAnswer(blocks, answer).length, 4, "normal tailoring still adds");
});

test("redraws a LibreOffice PDF (fonts with their own letter maps) with every letter intact", async () => {
  const bytes = new Uint8Array(readFileSync(new URL("./fixtures/resume-table-libreoffice.pdf", import.meta.url)));
  const blocks = await pdfBlocks(bytes.slice());
  const edits = { "Kafka, Spark": "Kafka, Spark, Airflow" };
  const r = await keepPagePdf(bytes, tailored(blocks, edits));
  assert.equal(r.placed, 1);
  const before = (await pageText(bytes)).filter((t) => t !== "Kafka, Spark");
  const after = (await pageText(r.bytes)).filter((t) => t !== "Kafka, Spark, Airflow");
  assert.deepEqual(after, before, "digits and punctuation read the same as before");
  assert.ok((await pageText(r.bytes)).includes("Kafka, Spark, Airflow"));
});

/** Each word on page 1 with whether it's drawn bold, and its baseline. */
async function words(bytes: Uint8Array) {
  const mupdf = await import("mupdf");
  const page = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0);
  const out: { w: string; bold: boolean; y: number; x: number }[] = [];
  let cur: (typeof out)[number] | null = null;
  page.toStructuredText("preserve-whitespace").walk({
    onChar(c, origin, font) {
      const bold = font.isBold() || /bold/i.test(font.getName());
      if (!c.trim()) return void (cur = null);
      if (!cur || cur.y !== origin[1]) out.push((cur = { w: "", bold, y: origin[1], x: origin[0] }));
      cur.w += c;
      cur.bold &&= bold;
    },
    endLine() {
      cur = null;
    },
  });
  return out;
}

test("a bullet with bold keywords stays regular, keeps its marker and its bold words, under the job title", async () => {
  const bytes = new Uint8Array(readFileSync(new URL("./fixtures/resume-bold-keywords.pdf", import.meta.url)));
  const blocks = await pdfBlocks(bytes.slice());
  // Wrapped, justified lines with bold words read as one bullet each.
  const led = blocks.find((b) => b.text.startsWith("Led the design"))!;
  assert.equal(led.kind, "bullet");
  assert.ok(led.text.endsWith("99.99% availability."), led.text);
  assert.equal(blocks.filter((b) => b.kind === "bullet").length, 5);
  const front = blocks.find((b) => b.text.startsWith("Frontend & UI:"))!;
  assert.ok(front.text.endsWith("Kendo UI."), front.text);

  const edits: Record<string, string> = {
    [led.text]: "Led the design and delivery of a cloud-native product built with Java 17, Spring Boot 3.0 and TypeScript, achieving a 40% faster transaction rate and 99.99% availability.",
    [front.text]: "Frontend & UI: React.js (17/18), TypeScript, HTML5, CSS3, Angular (15–18), React Native, Redux, Material UI, SASS/LESS, Kendo UI",
  };
  const r = await keepPagePdf(bytes, tailored(blocks, edits));
  assert.equal(r.placed, 2);
  assert.equal(r.missed, 0);
  const text = await pageText(r.bytes);
  assert.ok(text.includes(edits[led.text]), "rewrite reads as one bullet");
  assert.ok(text.includes("Senior Software Engineer (Jun 2023 – Present)"), "job title line untouched");

  const ws = await words(r.bytes);
  const title = ws.find((w) => w.w === "Present)")!;
  const ledWord = ws.find((w) => w.w === "Led")!;
  assert.ok(ledWord.y - title.y > 8, "rewrite starts below the job title, not on top of it");
  const bullet = ws.find((w) => /^[•●\uf0b7]$/.test(w.w) && Math.abs(w.y - ledWord.y) < 2);
  assert.ok(bullet, "bullet marker kept");
  const bold = (w: string) => ws.find((x) => x.w.replace(/[,.]$/, "") === w && x.y >= ledWord.y)!.bold;
  assert.equal(bold("Led"), true);
  assert.equal(bold("Java"), true);
  assert.equal(bold("design"), false, "body words stay regular");
  assert.equal(bold("TypeScript"), false, "new words are regular");
  const label = ws.find((x) => x.w === "Frontend")!;
  assert.equal(label.bold, true, "skills label stays bold");
  assert.equal(ws.find((x) => x.w.startsWith("React.js") && x.y === label.y)!.bold, false, "skills list stays regular");
});
