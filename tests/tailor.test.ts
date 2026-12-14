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
