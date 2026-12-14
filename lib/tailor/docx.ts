// Word (.docx) resumes for tailoring: read blocks with their look, write the person's own file
// back with new words (same fonts, spacing and design), and build a plain one-column .docx.
// Runs in the browser and in Node (tests). A .docx is a zip; the text is in word/document.xml.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { BULLET_RE, DEFAULT_STYLE, type Block, type BlockKind, type BlockStyle, type OutBlock } from "./types";

const P_RE = /<w:p\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:p>)/g;
const SERIF = /georgia|times|garamond|cambria|merriweather|serif|book|palatino|baskerville|caslon|didot|bodoni|charter|minion|playfair|lora|crimson/i;

export const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
export const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const attr = (xml: string, tag: string, name = "w:val") => {
  const m = new RegExp(`<${tag}\\b[^>]*?${name}="([^"]*)"`).exec(xml);
  return m ? m[1] : null;
};
const onOff = (xml: string, tag: string) => {
  const m = new RegExp(`<${tag}(\\s[^>]*)?/?>`).exec(xml);
  if (!m) return null;
  const v = /w:val="([^"]*)"/.exec(m[1] ?? "");
  return !v || !["0", "false", "off"].includes(v[1]);
};

type RunLook = Partial<Pick<BlockStyle, "font" | "size" | "bold" | "italic" | "color" | "caps">>;
function runLook(rPr: string): RunLook {
  const out: RunLook = {};
  const font = attr(rPr, "w:rFonts", "w:ascii") ?? attr(rPr, "w:rFonts", "w:hAnsi");
  if (font) out.font = font;
  const sz = attr(rPr, "w:sz");
  if (sz && +sz > 0) out.size = +sz / 2;
  const b = onOff(rPr, "w:b");
  if (b != null) out.bold = b;
  const i = onOff(rPr, "w:i");
  if (i != null) out.italic = i;
  const caps = onOff(rPr, "w:caps");
  if (caps != null) out.caps = caps;
  const color = attr(rPr, "w:color");
  if (color && /^[0-9a-f]{6}$/i.test(color) && color !== "000000") out.color = `#${color.toLowerCase()}`;
  return out;
}

interface StyleDef {
  basedOn?: string;
  run: RunLook;
  align?: BlockStyle["align"];
  list: boolean;
  heading: boolean;
}
function readStyles(xml: string): { defaults: RunLook; styles: Map<string, StyleDef> } {
  const dm = /<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/.exec(xml);
  const defaults = dm ? runLook(dm[1]) : {};
  const styles = new Map<string, StyleDef>();
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = /w:styleId="([^"]*)"/.exec(m[1])?.[1];
    if (!id) continue;
    const body = m[2];
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(body)?.[1] ?? "";
    const name = attr(body, "w:name") ?? id;
    const jc = attr(body, "w:jc");
    styles.set(id, {
      basedOn: attr(body, "w:basedOn") ?? undefined,
      run: runLook(rPr),
      align: jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : undefined,
      list: /<w:numPr>/.test(body) || /list|bullet/i.test(name),
      heading: /^(heading|title)/i.test(name) || /^heading/i.test(id),
    });
  }
  return { defaults, styles };
}
function styleChain(styles: Map<string, StyleDef>, id: string | null): StyleDef[] {
  const out: StyleDef[] = [];
  for (let cur = id, n = 0; cur && n < 10; n++) {
    const s = styles.get(cur);
    if (!s) break;
    out.unshift(s);
    cur = s.basedOn ?? null;
  }
  return out;
}

interface Run {
  xml: string;
  start: number;
  end: number;
  text: string;
  rPr: string;
}
/** Runs of one paragraph that hold text (tabs count as "\t"). */
function textRuns(p: string): Run[] {
  const runs: Run[] = [];
  for (const m of p.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g)) {
    const xml = m[0];
    let text = "";
    for (const t of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t\s*\/>|<w:tab\/>|<w:br\/>/g)) {
      if (t[0].startsWith("<w:tab")) text += "\t";
      else if (t[0].startsWith("<w:br")) text += " ";
      else text += unescapeXml(t[1] ?? "");
    }
    if (!text) continue;
    runs.push({ xml, start: m.index!, end: m.index! + xml.length, text, rPr: /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(xml)?.[1] ?? "" });
  }
  return runs;
}

const paraText = (p: string) => textRuns(p).map((r) => r.text).join("");

export function docxParagraphs(xml: string): { list: string[]; spans: [number, number][] } {
  const list: string[] = [];
  const spans: [number, number][] = [];
  for (const m of xml.matchAll(P_RE)) {
    list.push(m[0]);
    spans.push([m.index!, m.index! + m[0].length]);
  }
  return { list, spans };
}

/** Blocks of a Word resume, with each paragraph's look. */
export function docxBlocks(bytes: Uint8Array): Block[] {
  const files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" || f.name === "word/styles.xml" });
  const doc = files["word/document.xml"];
  if (!doc) throw new Error("That .docx file looks empty or damaged.");
  const { defaults, styles } = readStyles(files["word/styles.xml"] ? strFromU8(files["word/styles.xml"]) : "");
  const normal = styleChain(styles, "Normal");
  const base: BlockStyle = { ...DEFAULT_STYLE, size: 11, ...defaults, ...Object.assign({}, ...normal.map((s) => s.run)) };
  const raw: (Omit<Block, "id" | "kind"> & { list: boolean; heading: boolean })[] = [];
  docxParagraphs(strFromU8(doc)).list.forEach((p, idx) => {
    const runs = textRuns(p);
    const text = runs.map((r) => r.text).join("").replace(/[  ]+/g, " ").trim();
    if (!text) return;
    const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(p)?.[1] ?? "";
    const chain = styleChain(styles, attr(pPr, "w:pStyle"));
    // The look of the paragraph is the look of its longest run.
    const main = runs.reduce((a, b) => (b.text.trim().length > a.text.trim().length ? b : a), runs[0]);
    const look: BlockStyle = { ...base, ...Object.assign({}, ...chain.map((s) => s.run)), ...runLook(main.rPr) };
    const jc = attr(pPr, "w:jc");
    look.align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : chain.reduce<BlockStyle["align"] | undefined>((a, s) => s.align ?? a, undefined) ?? "left";
    look.serif = SERIF.test(look.font);
    if (!look.caps && text.length > 3 && text === text.toUpperCase() && /[A-Z]/.test(text)) look.caps = true;
    raw.push({ text, style: look, p: idx, list: /<w:numPr>/.test(pPr) || chain.some((s) => s.list) || BULLET_RE.test(text), heading: chain.some((s) => s.heading) });
  });
  return classify(raw);
}

/** Names each block's part: name, contact line, section heading, role line, bullet or plain line. */
export function classify(raw: (Omit<Block, "id" | "kind"> & { list?: boolean; heading?: boolean })[]): Block[] {
  if (!raw.length) return [];
  const sizes = raw.map((r) => r.style.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)];
  const biggest = Math.max(...sizes);
  let nameAt = raw.findIndex((r, i) => i < 4 && r.style.size === biggest && biggest > body && r.text.length < 60);
  if (nameAt < 0) nameAt = 0;
  return raw.map((r, i): Block => {
    const t = r.text;
    const words = t.split(/\s+/).length;
    let kind: BlockKind = "line";
    if (i === nameAt) kind = "name";
    else if (i <= nameAt + 2 && i > nameAt && /@|\+?\d[\d\s().-]{7,}|linkedin|github|\.com|\|/i.test(t)) kind = "contact";
    else if (r.list) kind = "bullet";
    // A line with dates on the right ("Engineer\t2019 – 2022") is a role line, never a heading.
    else if ((r.heading || ((r.style.caps || r.style.size > body + 0.4) && words <= 5) || (r.style.bold && r.style.caps)) && words <= 6 && !/[.:]$/.test(t) && !/\t.*\d{4}/.test(t)) kind = "heading";
    else if (t.includes("\t") || (r.style.bold && words <= 14 && !/[.]$/.test(t))) kind = "role";
    return { id: `b${i}`, kind, text: kind === "bullet" ? t.replace(BULLET_RE, "") : t, style: r.style, p: r.p };
  });
}

/* ---------- write the person's own file back ---------- */

function setParagraphText(p: string, text: string): string {
  const runs = textRuns(p);
  if (!runs.length) return p;
  const old = runs.map((r) => r.text).join("");
  // Keep runs that sit wholly inside the unchanged start (a bold "Skills:" lead-in stays bold).
  let common = 0;
  while (common < old.length && common < text.length && old[common] === text[common]) common++;
  let keep = 0;
  let pos = 0;
  while (keep < runs.length - 1 && pos + runs[keep].text.length <= common) pos += runs[keep++].text.length;
  const rest = text.slice(pos);
  const target = runs[keep];
  const rPr = target.rPr ? `<w:rPr>${target.rPr}</w:rPr>` : "";
  const parts = rest.split("\t").map((s) => (s ? `<w:t xml:space="preserve">${escapeXml(s)}</w:t>` : ""));
  const newRun = `<w:r>${rPr}${parts.join("<w:tab/>")}</w:r>`;
  let out = p.slice(0, target.start) + newRun;
  let cursor = target.end;
  for (const r of runs.slice(keep + 1)) {
    out += p.slice(cursor, r.start); // keeps bookmarks, proofing marks and the like between runs
    cursor = r.end;
  }
  return out + p.slice(cursor);
}

/**
 * The person's own Word file with the tailored words. Reworded paragraphs keep their formatting,
 * added bullets copy the bullet above them, and moved bullets swap places with their neighbours.
 */
export function editDocx(bytes: Uint8Array, blocks: OutBlock[]): Uint8Array {
  const files = unzipSync(bytes);
  const xml = strFromU8(files["word/document.xml"]);
  const { list, spans } = docxParagraphs(xml);
  const out = [...list];
  const inserted = new Map<number, string[]>();
  // Moves: blocks of one run of sibling bullets come out in the new order.
  const groups = new Map<string, { slots: number[]; order: number[] }>();
  const groupOf = (p: number) => {
    let start = p;
    while (start > 0 && /^\s*$/.test(xml.slice(spans[start - 1][1], spans[start][0])) && paraText(list[start - 1]).trim()) start--;
    return String(start);
  };
  // A typed bullet ("• ") is part of the text: keep it in front of new words.
  const lead = (p: number) => BULLET_RE.exec(paraText(list[p]))?.[0] ?? "";
  let lastP = -1;
  for (const b of blocks) {
    if (b.p == null) {
      if (b.change === "added" && lastP >= 0) {
        const copy = setParagraphText(list[lastP], lead(lastP) + b.text);
        inserted.set(lastP, [...(inserted.get(lastP) ?? []), copy]);
      }
      continue;
    }
    lastP = b.p;
    if (b.was != null && b.text !== b.was) out[b.p] = setParagraphText(list[b.p], lead(b.p) + b.text);
    const g = groupOf(b.p);
    const e = groups.get(g) ?? { slots: [], order: [] };
    e.slots.push(b.p);
    e.order.push(b.p);
    groups.set(g, e);
  }
  const placed = [...out];
  for (const { slots, order } of groups.values()) {
    const sorted = [...slots].sort((a, b) => a - b);
    sorted.forEach((slot, k) => (placed[slot] = out[order[k]]));
    // Added bullets follow the paragraph they were written under, wherever it went.
    sorted.forEach((slot, k) => {
      const add = inserted.get(order[k]);
      if (add) placed[slot] += add.join("");
    });
  }
  for (const [after, add] of inserted) if (![...groups.values()].some((g) => g.slots.includes(after))) placed[after] += add.join("");
  let doc = "";
  let cursor = 0;
  spans.forEach(([s, e], i) => {
    doc += xml.slice(cursor, s) + placed[i];
    cursor = e;
  });
  doc += xml.slice(cursor);
  files["word/document.xml"] = strToU8(doc);
  return zipSync(files as Zippable, { level: 6 });
}

/* ---------- plain one-column template ---------- */

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** A plain one-column Word resume (Arial, standard headings) from blocks. */
export function cleanDocx(blocks: Block[]): Uint8Array {
  const run = (t: string, rPr = "") =>
    t.split("\t").map((s, i) => `${i ? "<w:r><w:tab/></w:r>" : ""}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(s)}</w:t></w:r>`).join("");
  const tabs = '<w:tabs><w:tab w:val="right" w:pos="10080"/></w:tabs>';
  const body = blocks
    .map((b) => {
      switch (b.kind) {
        case "name":
          return `<w:p><w:pPr><w:spacing w:after="40"/></w:pPr>${run(b.text, '<w:b/><w:sz w:val="40"/>')}</w:p>`;
        case "contact":
          return `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr>${run(b.text.replace(/\t+/g, " · "), '<w:color w:val="333333"/><w:sz w:val="19"/>')}</w:p>`;
        case "heading":
          return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="2" w:color="111111"/></w:pBdr><w:spacing w:before="260" w:after="100"/></w:pPr>${run(b.text.toUpperCase(), '<w:b/><w:spacing w:val="20"/><w:sz w:val="20"/>')}</w:p>`;
        case "role":
          return `<w:p><w:pPr>${tabs}<w:spacing w:before="120" w:after="20"/></w:pPr>${run(b.text, "<w:b/>")}</w:p>`;
        case "bullet":
          return `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="30"/><w:ind w:left="360" w:hanging="220"/></w:pPr>${run(b.text)}</w:p>`;
        default:
          return `<w:p><w:pPr>${tabs}<w:spacing w:after="40"/></w:pPr>${run(b.text)}</w:p>`;
      }
    })
    .join("");
  const files: Zippable = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>',
    ),
    "word/styles.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="21"/><w:color w:val="111111"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
    ),
    "word/numbering.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="220"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="864" w:right="1080" w:bottom="864" w:left="1080" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    ),
  };
  return zipSync(files, { level: 6 });
}

/** Blocks from plain text (a pasted resume or a .txt file). */
export function textBlocks(text: string): Block[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/[  ]+/g, " ").trim()).filter(Boolean);
  return classify(
    lines.map((t, i) => ({
      text: t,
      list: BULLET_RE.test(t),
      style: { ...DEFAULT_STYLE, size: i === 0 ? 18 : 10.5, caps: t.length > 3 && t === t.toUpperCase() && /[A-Z]/.test(t) },
    })),
  );
}
