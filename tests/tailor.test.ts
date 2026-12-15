import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { applyAnswer, blocksForAi } from "../lib/tailor/apply";
import { cleanDocx, docxBlocks, editDocx, textBlocks } from "../lib/tailor/docx";
import { cleanBlocks } from "../lib/tailor/types";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (runs: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${runs}</w:p>`;
const r = (t: string, rPr = "") => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const bullet = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';

function sampleDocx(): Uint8Array {
  const body = [
    p(r("Jordan Lee", '<w:b/><w:sz w:val="40"/><w:color w:val="123C4D"/>'), '<w:jc w:val="center"/>'),
    p(r("jordan@example.com · (555) 010-0142")),
    p(r("SUMMARY", '<w:b/><w:color w:val="1C6E8C"/>')),
    p(r("Platform engineer with 6 years on AWS.")),
    p(r("SKILLS", '<w:b/><w:color w:val="1C6E8C"/>')),
    p(r("Infrastructure:", "<w:b/>") + r(" Kubernetes, Docker, AWS")),
    p(r("EXPERIENCE", '<w:b/><w:color w:val="1C6E8C"/>')),
    p(r("Northwind · Senior Engineer", "<w:b/>") + "<w:r><w:tab/></w:r>" + r("2022 – Now")),
    p(r("Worked on the platform team."), bullet),
    p(r("Improved CI so deploys were faster."), bullet),
    p(r("Moved 14 services to Kubernetes."), bullet),
  ].join("");
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    "word/styles.xml": strToU8(`<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`),
  });
}

test("reads a Word resume's parts and look", () => {
  const b = docxBlocks(sampleDocx());
  assert.equal(b[0].kind, "name");
  assert.equal(b[0].style.align, "center");
  assert.equal(b[0].style.color, "#123c4d");
  assert.equal(b[0].style.size, 20);
  assert.ok(b[0].style.serif, "Georgia is a serif");
  assert.equal(b[1].kind, "contact");
  assert.equal(b[2].kind, "heading");
  assert.equal(b[7].kind, "role");
  assert.ok(b[7].text.includes("\t"));
  assert.deepEqual(b.slice(8).map((x) => x.kind), ["bullet", "bullet", "bullet"]);
});

test("applies only allowed changes", () => {
  const blocks = docxBlocks(sampleDocx());
  const out = applyAnswer(blocks, {
    rewrites: [
      { id: "b3", text: "SRE with 6 years running Kubernetes on AWS." },
      { id: "b0", text: "Someone Else" }, // name: never
      { id: "b7", text: "Other Co" }, // role line: never
      { id: "b5", text: "Infrastructure: Kubernetes, Terraform, Docker, AWS" },
      { id: "b8", text: "Owned uptime and on-call for 40 services." },
    ],
    additions: [{ after: "b9", text: "Built SOC 2 change controls in Terraform." }],
    moves: [{ id: "b10", before: "b8" }, { id: "b8", before: "b2" }],
    keywords: ["Kubernetes"],
    cover_note: "Hi",
  });
  assert.equal(out.find((b) => b.id === "b0")!.text, "Jordan Lee");
  assert.equal(out.find((b) => b.id === "b7")!.change, "same");
  assert.equal(out.find((b) => b.id === "b3")!.change, "reworded");
  const ids = out.map((b) => b.id);
  assert.deepEqual(ids.slice(8), ["b10", "b8", "b9", "n0"], "moved within the role only; the new bullet follows its anchor");
  assert.equal(out.find((b) => b.id === "b10")!.change, "moved");
  assert.ok(blocksForAi(blocks).includes("[b8|bullet] Worked on the platform team."));
});

test("writes the person's own Word file with the new words", () => {
  const src = sampleDocx();
  const blocks = docxBlocks(src);
  const out = applyAnswer(blocks, {
    rewrites: [
      { id: "b5", text: "Infrastructure: Kubernetes, Terraform, Docker, AWS" },
      { id: "b8", text: "Owned uptime & on-call for 40 services." },
    ],
    additions: [{ after: "b9", text: "Built SOC 2 change controls." }],
    moves: [{ id: "b10", before: "b8" }],
    keywords: [],
    cover_note: "",
  });
  const edited = editDocx(src, out);
  const xml = strFromU8(unzipSync(edited)["word/document.xml"]);
  // The bold lead-in stays its own bold run; the rest takes the plain run's look.
  assert.match(xml, /<w:b\/><\/w:rPr><w:t xml:space="preserve">Infrastructure:<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> Kubernetes, Terraform, Docker, AWS<\/w:t>/);
  assert.ok(xml.includes("Owned uptime &amp; on-call"));
  const again = docxBlocks(edited);
  assert.deepEqual(
    again.filter((b) => b.kind === "bullet").map((b) => b.text),
    ["Moved 14 services to Kubernetes.", "Owned uptime & on-call for 40 services.", "Improved CI so deploys were faster.", "Built SOC 2 change controls."],
  );
  assert.equal(again[0].text, "Jordan Lee");
  assert.ok(again[7].text.includes("\t2022 – Now"), "tabbed role line untouched");
});

test("clean template and pasted text", () => {
  const blocks = textBlocks("Jordan Lee\njordan@example.com\nEXPERIENCE\n• Built things.\n• Ran things.");
  assert.deepEqual(blocks.map((b) => b.kind), ["name", "contact", "heading", "bullet", "bullet"]);
  const again = docxBlocks(cleanDocx(blocks));
  assert.deepEqual(again.map((b) => b.text), ["Jordan Lee", "jordan@example.com", "EXPERIENCE", "Built things.", "Ran things."]);
});

test("cleanBlocks rejects junk and trims styles", () => {
  assert.equal(cleanBlocks("nope"), null);
  assert.equal(cleanBlocks([]), null);
  const [b] = cleanBlocks([{ id: "b0", kind: "weird", text: "Hi", style: { color: "red", size: 400, font: "Ari<al>" } }])!;
  assert.equal(b.kind, "line");
  assert.equal(b.style.color, "");
  assert.equal(b.style.size, 40);
  assert.equal(b.style.font, "Arial");
});

test("job terms: AI read v2 keywords, older rows and covered terms", async () => {
  const { jobTerms } = await import("../lib/server/tailor");
  const { coveredTerms } = await import("../lib/tailor/apply");
  const base = { must: ["Go"], nice: ["AWS"] };
  assert.deepEqual(jobTerms({ ...base, ai: null }), { must: ["Go"], nice: ["AWS"], keywords: [] });
  const v1 = jobTerms({ ...base, ai: { skills_must: ["Kubernetes"], skills_nice: [] } });
  assert.deepEqual(v1, { must: ["Kubernetes"], nice: ["AWS"], keywords: [] });
  const v2 = jobTerms({ ...base, ai: { version: 2, skills_must: ["Kubernetes"], skills_nice: ["Go"], keywords: ["incident response", "SOC 2"] } });
  assert.deepEqual(v2.keywords, ["incident response", "SOC 2"]);
  const shown = coveredTerms(["Kubernetes", "Go", "incident response", "SOC 2", "C++"], [
    { text: "Ran Kubernetes (EKS) and led incident response." },
    { text: "Built SOC 2 checks in Go." },
  ]);
  assert.deepEqual(shown, ["Kubernetes", "Go", "incident response", "SOC 2"]);
});

/* ---------- PDF reading order (two-column designs) ---------- */
import { columns, pdfBlocks } from "../lib/tailor/pdf-layout";

const box = (x: number, y: number, w: number) => ({ x, y, w });

test("splits a sidebar design into columns and keeps a one-column page whole", () => {
  // Sidebar at x 20-170, main column at x 200-580, a name across the top.
  const side = Array.from({ length: 10 }, (_, i) => box(20, 100 + i * 14, 120));
  const main = Array.from({ length: 20 }, (_, i) => box(200, 90 + i * 14, i % 3 ? 370 : 200));
  const name = box(150, 40, 300);
  const g = columns([name, ...side, ...main], 612);
  assert.deepEqual(g.map((x) => [x.side, x.items.length]), [["page", 1], ["left", 10], ["right", 20]]);

  // One column with dates pushed to the right edge: no split.
  const body = Array.from({ length: 20 }, (_, i) => box(50, 90 + i * 14, i % 4 ? 480 : 250));
  const dates = Array.from({ length: 4 }, (_, i) => box(500, 90 + i * 56, 60));
  assert.equal(columns([...body, ...dates], 612).length, 1);
});

test("reads a two-column PDF one column at a time", async () => {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 0, y: 0, width: 180, height: 792, color: rgb(0.12, 0.23, 0.37) });
  const white = rgb(1, 1, 1);
  const side: [string, boolean][] = [["CONTACT", true], ["sam@example.com", false], ["(555) 010-2000", false], ["SKILLS", true], ["Python, Go", false], ["AWS, Docker", false], ["Kubernetes", false], ["EDUCATION", true], ["B.S. Computer Science", false], ["State University, 2018", false]];
  page.drawText("Sam Park", { x: 24, y: 740, size: 22, font: fb, color: white });
  side.forEach(([t, b], i) => page.drawText(t, { x: 24, y: 700 - i * 16, size: b ? 10 : 10, font: b ? fb : f, color: white }));
  const main: [string, number, boolean][] = [
    ["EXPERIENCE", 210, true],
    ["Senior Engineer", 210, true],
    ["Built the billing service in Go for 400 customers and moved it to", 224, false],
    ["Kubernetes.", 224, false],
    ["Cut deploy time from 40 to 9 minutes with new CI checks.", 224, false],
    ["Led the on-call rotation for the payments team of six.", 224, false],
    ["Engineer", 210, true],
    ["Wrote data pipelines in Python for daily sales reports and", 224, false],
    ["dashboards.", 224, false],
    ["Added tests that caught 30 bugs before release.", 224, false],
  ];
  main.forEach(([t, x, b], i) => page.drawText(t, { x, y: 700 - i * 14, size: 10.5, font: b ? fb : f }));
  const blocks = await pdfBlocks(await doc.save());
  const text = blocks.map((b) => b.text);
  // Sidebar lines stay on their own, in order, and never join main-column lines.
  assert.ok(text.indexOf("sam@example.com") < text.indexOf("Python, Go"));
  assert.ok(text.indexOf("Kubernetes") < text.indexOf("EXPERIENCE"), "sidebar first, then the main column");
  assert.ok(text.every((t) => !(t.includes("@") && t.includes("Engineer"))), "no line mixes both columns");
  // Wrapped lines in the main column join back into one bullet.
  assert.ok(text.includes("Built the billing service in Go for 400 customers and moved it to Kubernetes."));
  // White sidebar text is not kept as white (the rebuilt page has no dark sidebar behind it).
  assert.ok(blocks.every((b) => b.style.color !== "#ffffff"));
});

test("rewrites never hedge a skill the job asks for", async () => {
  const { unhedge } = await import("../lib/tailor/apply");
  assert.equal(unhedge("RESTful APIs, C++ (working knowledge), Go (working knowledge)"), "RESTful APIs, C++, Go");
  assert.equal(unhedge("backend systems in Java and Go-adjacent cloud-native stacks."), "backend systems in Java and Go cloud-native stacks.");
  assert.equal(unhedge("Go (familiar), Rust (basic exposure), Kafka (some experience)."), "Go, Rust, Kafka.");
  // Real version and service lists stay.
  assert.equal(unhedge("Angular (15–18), React Native (0.66/0.71), AWS (EC2, S3)"), "Angular (15–18), React Native (0.66/0.71), AWS (EC2, S3)");
});

test("tailoring keeps to the resume: invented skills, skipped skills and clearance claims go back (Dec 15)", async () => {
  const { keepToResume, gapTerms } = await import("../lib/tailor/apply");
  const blocks = docxBlocks(sampleDocx());
  const out = applyAnswer(blocks, {
    rewrites: [
      { id: "b3", text: "Platform engineer with 6 years on AWS and Kubernetes." }, // only resume facts: kept
      { id: "b5", text: "Infrastructure: Kubernetes, Terraform, Angular, Docker, AWS" }, // Terraform + Angular are new
      { id: "b8", text: "Worked on the platform team for federal government clients." }, // government claim
      { id: "b9", text: "Improved CI/CD so deploys were faster; holds an active Secret clearance." }, // clearance claim
    ],
    additions: [{ after: "b9", text: "Built Terraform modules." }],
    moves: [],
    keywords: [],
    cover_note: "",
  });
  const { blocks: kept, removed } = keepToResume(blocks, out, ["Kubernetes", "Terraform", "AWS", "CI/CD"], ["Angular"]);
  const text = (id: string) => kept.find((b) => b.id === id)!;
  assert.equal(text("b3").change, "reworded");
  assert.equal(text("b5").text, "Infrastructure: Kubernetes, Docker, AWS");
  assert.equal(text("b5").change, "same");
  assert.equal(text("b8").text, "Worked on the platform team.");
  assert.equal(text("b9").text, "Improved CI so deploys were faster.");
  assert.ok(!kept.some((b) => b.change === "added"), "new bullets never stay");
  for (const t of ["Terraform", "Angular", "Government or defense work", "Security clearance"]) assert.ok(removed.includes(t), t);
  assert.deepEqual(gapTerms(["Kubernetes", "Terraform", "AWS", "Rust"], blocks), ["Terraform", "Rust"]);
});
