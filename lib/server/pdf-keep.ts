// "Your layout" for PDF resumes, kept exactly: the person's own PDF with only the words changed.
//
// A PDF has no paragraphs, only letters placed at fixed spots, so text can't reflow. We keep the
// page as it is (shapes, colors, lines, images, links), take all text off it, and draw the text
// back in the same order: unchanged lines letter by letter at their old spots, rewritten
// paragraphs wrapped into the lines they used before. New words use the PDF's own embedded font
// when it has every letter needed, else a free font with the same letter widths (assets/fonts).
// Rewrites must fit their old space; the tailoring step is told each paragraph's budget
// (`budgets`) and checks its answers (`fits`).
//
// Server only (MuPDF, WebAssembly; AGPL, see README). Pages are read up to MAX_PAGES.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { columns } from "../tailor/pdf-layout";
import type { Block, OutBlock } from "../tailor/types";

type Mupdf = typeof import("mupdf");
type MFont = import("mupdf").Font;
type PDFDocument = import("mupdf").PDFDocument;

const MAX_PAGES = 4;
/** Rewritten text may shrink by up to this many points to fit its lines. */
const MAX_SHRINK = 0.5;
const BULLET = /^[•●▪■◦○‣∙·\-–—*]$/;

let mupdfP: Promise<Mupdf> | null = null;
const lib = () => (mupdfP ??= import("mupdf"));

/** One glyph as the page draws it (device space, y down). */
interface Char {
  /** The text it stands for ("" for none; a ligature's first glyph carries all its letters). */
  c: string;
  /** Glyph id in its font; -1 never (continuations are merged into `c`). */
  gid: number;
  x: number;
  y: number;
  /** Right edge: x + advance. */
  r: number;
  font: MFont;
  /** Font size, and horizontal scale (1 = normal). */
  size: number;
  h: number;
  color: number[];
}
interface Line {
  page: number;
  /** Its words, spaces included (from space letters or from gaps). */
  text?: string;
  block: number;
  chars: Char[];
  /** Right edge of the column the line sits in (how far a rewrite may run). */
  colRight: number;
}
/** A paragraph of the resume found on the page: a run of lines, and where its words start. */
interface Slot {
  lines: number[];
  /** Index of the first letter that's text (after any bullet sign) in the first line. */
  start: number;
  font: MFont;
  size: number;
  color: number[];
  right: number;
}

const norm = (s: string) => s.replace(/^\s*(?:[•●▪■◦○‣∙·]\s*|[\-–—*]\s+)/, "").replace(/\s+/g, "");
const lineText = (l: Line) => l.text ?? textOf(l.chars);

/** Reads every glyph each page draws, in the page's own order, grouped into lines in reading order. */
async function open(bytes: Uint8Array) {
  const m = await lib();
  const doc = m.Document.openDocument(bytes, "application/pdf").asPDF();
  if (!doc) throw new Error("Not a PDF");
  const lines: Line[] = [];
  /** Text each font's glyphs stand for, as seen on the pages (for ToUnicode and for reuse). */
  const seen = new Map<string, Map<number, string>>();
  const pages = Math.min(doc.countPages(), MAX_PAGES);
  for (let p = 0; p < pages; p++) {
    const page = doc.loadPage(p);
    const glyphs: Char[] = [];
    let hidden = 0;
    let rotated = false;
    const take = (text: import("mupdf").Text, ctm: number[], cs: import("mupdf").ColorSpace | null, color: number[]) => {
      const rgb = toRgb(cs, color);
      text.walk({
        showGlyph(font, trm, gid, unicode) {
          const t = m.Matrix.concat(trm, ctm as import("mupdf").Matrix);
          // NFKC: a ligature glyph read as "ﬁ" stands for the letters "fi".
          const ch = unicode > 0 ? String.fromCodePoint(unicode).normalize("NFKC") : "";
          if (gid < 0) {
            // More letters of the glyph before (a ligature like "fi").
            const last = glyphs[glyphs.length - 1];
            if (last) last.c += ch;
            return;
          }
          if (Math.abs(t[1]) > 1e-3 || Math.abs(t[2]) > 1e-3 || t[0] <= 0 || t[3] >= 0) rotated = true;
          const size = Math.abs(t[3]);
          const h = t[0] / size;
          const x = t[4];
          glyphs.push({ c: ch, gid, x, y: t[5], r: x + font.advanceGlyph(gid) * size * h, font, size, h, color: rgb });
        },
      });
    };
    const dev = new m.Device({
      fillText: (text, ctm, cs, color) => take(text, ctm, cs, color),
      strokeText: (text, _s, ctm, cs, color) => take(text, ctm, cs, color),
      ignoreText: () => void hidden++,
      clipText: () => void hidden++,
    });
    page.run(dev, m.Matrix.identity);
    dev.close();
    // Invisible text (a scan with a text layer) or turned text: not a page we can redraw.
    if (hidden || rotated) throw new Error(hidden ? "Hidden text on the page" : "Turned text on the page");
    for (const g of glyphs) {
      const k = g.font.getName();
      if (!seen.has(k)) seen.set(k, new Map());
      if (g.c) seen.get(k)!.set(g.gid, g.c);
    }
    // Lines: glyphs on one baseline, left to right, with no big jump.
    const pageLines: Line[] = [];
    const sorted = [...glyphs].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const g of sorted) {
      const l = pageLines.find((pl) => {
        const last = pl.chars[pl.chars.length - 1];
        return Math.abs(last.y - g.y) < Math.max(1, g.size * 0.2) && g.x >= last.x - 0.5 && g.x - last.r < g.size * 2.2;
      });
      if (l) l.chars.push(g);
      else pageLines.push({ page: p, block: 0, chars: [g], colRight: 0 });
    }
    // Spaces: a gap wider than a fifth of the size counts as one (some PDFs draw no space letters).
    for (const l of pageLines) l.text = textOf(l.chars);
    // Reading order: column by column, top to bottom (as lib/tailor/pdf-layout.ts reads it).
    const items = pageLines.map((l) => ({ l, x: l.chars[0].x, y: l.chars[0].y, w: l.chars[l.chars.length - 1].r - l.chars[0].x }));
    columns(items, page.getBounds()[2]).forEach((g, col) => {
      const right = Math.max(...g.items.map((i) => i.x + i.w));
      g.items.sort((a, b) => a.y - b.y || a.x - b.x);
      for (const i of g.items) {
        i.l.colRight = right;
        i.l.block = col;
        lines.push(i.l);
      }
    });
  }
  return { m, doc, lines, seen };
}

function textOf(chars: Char[]): string {
  let t = "";
  chars.forEach((ch, i) => {
    const prev = chars[i - 1];
    if (prev && ch.c !== " " && !t.endsWith(" ") && ch.x - prev.r > ch.size * 0.2) t += " ";
    t += ch.c;
  });
  return t;
}

function toRgb(cs: import("mupdf").ColorSpace | null, c: number[]): number[] {
  const n = cs?.getNumberOfComponents() ?? c.length;
  if (n === 1) return [c[0], c[0], c[0]];
  if (n === 4) return [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
  return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
}

/** Finds each editable block's lines on the page (by its original words). */
function findSlots(lines: Line[], blocks: { id: string; kind: string; text: string }[]): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  const used = new Set<number>();
  for (const b of blocks) {
    if (b.kind !== "bullet" && b.kind !== "line") continue;
    const want = norm(b.text);
    if (want.length < 3) continue;
    for (let i = 0; i < lines.length && !slots.has(b.id); i++) {
      if (used.has(i)) continue;
      let acc = "";
      for (let j = i; j < Math.min(lines.length, i + 10); j++) {
        if (used.has(j) || lines[j].page !== lines[i].page) break;
        acc += lineText(lines[j]);
        const got = norm(acc);
        if (got === want) {
          const run = Array.from({ length: j - i + 1 }, (_, k) => i + k);
          const first = lines[i].chars;
          let start = 0;
          while (start < first.length && (!first[start].c.trim() || BULLET.test(first[start].c))) start++;
          const main = first[start] ?? first[0];
          const right = Math.max(...run.map((k) => Math.max(lines[k].colRight, ...lines[k].chars.map((c) => c.r))));
          slots.set(b.id, { lines: run, start, font: main.font, size: main.size, color: main.color, right });
          run.forEach((k) => used.add(k));
          break;
        }
        if (!want.startsWith(got)) break;
      }
    }
  }
  return slots;
}

/* ---------- fonts ---------- */

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const FAMILIES: [RegExp, string][] = [
  [/calibri|carlito/i, "Carlito"],
  [/cambria|caladea/i, "Caladea"],
  [/times|liberationserif|tinos|georgia|garamond|palatino|baskerville|book ?antiqua|minion|charter|merriweather|lora|serif/i, "LiberationSerif"],
  [/./, "LiberationSans"],
];
const fontCache = new Map<string, MFont>();
/** Our own font files: their built-in letter map is right. Fonts inside a PDF may map letters their own way. */
const ours = new WeakSet<MFont>();

async function standIn(m: Mupdf, f: MFont): Promise<MFont> {
  const name = f.getName().replace(/^[A-Z]{6}\+/, "");
  const fam = FAMILIES.find(([re]) => re.test(name))![1];
  const bold = f.isBold() || /bold|black|heavy|semibold|demi/i.test(name);
  const italic = f.isItalic() || /italic|oblique/i.test(name);
  const style = bold && italic ? "BoldItalic" : bold ? "Bold" : italic ? "Italic" : "Regular";
  const file = `${fam}-${style}.ttf`;
  let font = fontCache.get(file);
  if (!font) {
    font = new m.Font(file.replace(".ttf", ""), new Uint8Array(await readFile(path.join(FONT_DIR, file))));
    fontCache.set(file, font);
    ours.add(font);
  }
  return font;
}

/**
 * Letter -> glyph for a font. For a font inside the PDF only the letters seen drawn on the page
 * count (its own letter map can be wrong, e.g. in LibreOffice exports); for our fonts, any letter.
 */
type Glyphs = (f: MFont, c: string) => number;
function glyphLookup(seen: Map<string, Map<number, string>>): Glyphs {
  const rev = new Map<string, Map<string, number>>();
  for (const [name, map] of seen) {
    const r = new Map<string, number>();
    for (const [gid, c] of map) if ([...c].length === 1 && !r.has(c)) r.set(c, gid);
    rev.set(name, r);
  }
  return (f, c) => (ours.has(f) ? f.encodeCharacter(c) : rev.get(f.getName())?.get(c) ?? 0);
}

const covers = (g: Glyphs, f: MFont, text: string) => [...text].every((c) => !c.trim() || g(f, c) > 0);
const wordWidth = (g: Glyphs, f: MFont, w: string, size: number) => [...w].reduce((s, c) => s + f.advanceGlyph(g(f, c)) * size, 0);
const spaceWidth = (g: Glyphs, f: MFont, size: number) => {
  const sp = g(f, " ");
  return sp > 0 ? f.advanceGlyph(sp) * size : size * 0.25;
};

/** Wraps text into lines of the given widths (one per slot line); null when it doesn't fit. */
function wrap(g: Glyphs, f: MFont, text: string, size: number, widths: number[]): string[] | null {
  const out: string[] = [];
  let line = "";
  let w = 0;
  const sp = spaceWidth(g, f, size);
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const ww = wordWidth(g, f, word, size);
    if (!line) {
      if (ww > (widths[out.length] ?? 0) + 0.5) return null;
      line = word;
      w = ww;
    } else if (w + sp + ww <= (widths[out.length] ?? 0) + 0.5) {
      line += " " + word;
      w += sp + ww;
    } else {
      out.push(line);
      if (out.length >= widths.length || ww > (widths[out.length] ?? 0) + 0.5) return null;
      line = word;
      w = ww;
    }
  }
  if (line) out.push(line);
  return out.length <= widths.length ? out : null;
}

/** Where each line of a slot starts, and how wide it may run. */
function slotGeometry(lines: Line[], s: Slot) {
  return s.lines.map((k, i) => {
    const chars = lines[k].chars;
    let a = i === 0 ? s.start : 0;
    while (a < chars.length && !chars[a].c.trim()) a++;
    const first = chars[a] ?? chars[0];
    return { x: first.x, y: first.y, width: s.right - first.x };
  });
}

/** How a rewrite of a slot would be drawn: font, size and lines; null when it doesn't fit. */
async function layoutSlot(m: Mupdf, g: Glyphs, lines: Line[], s: Slot, text: string) {
  const font = covers(g, s.font, text) ? s.font : await standIn(m, s.font);
  const geo = slotGeometry(lines, s);
  for (let size = s.size; size >= s.size - MAX_SHRINK - 1e-6; size -= 0.1) {
    const out = wrap(g, font, text, size, geo.map((x) => x.width));
    if (out) return { font, size, lines: out, geo };
  }
  return null;
}

/* ---------- what the tailoring step needs ---------- */

export interface PdfFit {
  /** Character budget per editable block id (about what fits in its lines). */
  budgets: Record<string, number>;
  /** True when this text fits where block `id` was (or the block isn't on the page at all). */
  fits(id: string, text: string): Promise<boolean>;
}

export async function pdfFit(bytes: Uint8Array, blocks: Block[]): Promise<PdfFit> {
  const { m, lines, seen } = await open(bytes);
  const g = glyphLookup(seen);
  const slots = findSlots(lines, blocks);
  const budgets: Record<string, number> = {};
  for (const [id, s] of slots) {
    const geo = slotGeometry(lines, s);
    // Average width per character (spaces included) of the paragraph as it is now.
    let span = 0;
    let count = 0;
    s.lines.forEach((k, i) => {
      const chars = lines[k].chars.slice(i === 0 ? s.start : 0).filter((c) => c.c.trim());
      if (chars.length < 2) return;
      span += chars[chars.length - 1].r - chars[0].x;
      count += textOf(chars).length;
    });
    const avg = count ? span / count : s.size * 0.45;
    budgets[id] = Math.max(10, Math.floor((geo.reduce((t, x) => t + x.width, 0) / avg) * 0.96));
  }
  return {
    budgets,
    async fits(id, text) {
      const s = slots.get(id);
      return !s || !!(await layoutSlot(m, g, lines, s, text));
    },
  };
}

/* ---------- the tailored file ---------- */

export interface KeptPdf {
  bytes: Uint8Array;
  /** Rewritten paragraphs drawn in place. */
  placed: number;
  /** Rewritten paragraphs we couldn't place (not found, or too long): their old words stay. */
  missed: number;
}

/** Throws when the page can't be edited this way (caller falls back to the rebuilt PDF). */
export async function keepPagePdf(bytes: Uint8Array, tailored: OutBlock[]): Promise<KeptPdf> {
  const { m, doc, lines, seen } = await open(bytes);
  if (lines.length < 5) throw new Error("No text to edit (scanned PDF?)");
  const g = glyphLookup(seen);
  // Find each changed block by its original words.
  const changed = tailored.filter((b) => (b.kind === "bullet" || b.kind === "line") && b.was != null && b.was !== b.text);
  const slots = findSlots(lines, changed.map((b) => ({ id: b.id, kind: b.kind, text: b.was ?? b.text })));
  const plans = new Map<number, NonNullable<Awaited<ReturnType<typeof layoutSlot>>> & { slot: Slot }>();
  let missed = changed.length - slots.size;
  for (const b of changed) {
    const s = slots.get(b.id);
    if (!s) continue;
    const plan = await layoutSlot(m, g, lines, s, b.text.replace(/\t+/g, " "));
    if (plan) plans.set(s.lines[0], { ...plan, slot: s });
    else missed++;
  }

  const pages = Math.min(doc.countPages(), MAX_PAGES);
  for (let p = 0; p < pages; p++) {
    const page = doc.loadPage(p) as import("mupdf").PDFPage;
    const ctm = page.getTransform();
    if (Math.abs(ctm[1]) > 1e-6 || Math.abs(ctm[2]) > 1e-6) throw new Error("Rotated page");
    const inv = m.Matrix.invert(ctm);
    const toPdf = (x: number, y: number) => [inv[0] * x + inv[2] * y + inv[4], inv[1] * x + inv[3] * y + inv[5]];

    // 1. Take every letter off the page; leave shapes, lines and images alone.
    const annot = page.createAnnotation("Redact");
    annot.setRect(page.getBounds());
    page.applyRedactions(false, m.PDFPage.REDACT_IMAGE_NONE, m.PDFPage.REDACT_LINE_ART_NONE, m.PDFPage.REDACT_TEXT_REMOVE);

    // 2. Draw it all back, in reading order.
    const res = fontResources(doc, page.getObject(), seen);
    const ops: string[] = [];
    const run: Run = (font, size, h, color, x, y, glyphs) => {
      if (!glyphs.length) return;
      const [px, py] = toPdf(x, y);
      const arr = glyphs.map((gl, i) => (i && Math.abs(gl.dx) > 0.01 ? `${num(gl.dx)} ` : "") + `<${gl.gid.toString(16).padStart(4, "0")}>`).join("");
      ops.push(`BT /${res(font)} ${num(size)} Tf ${fill(color)} ${num(h)} 0 0 1 ${num(px)} ${num(py)} Tm [${arr}] TJ ET`);
    };
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (l.page !== p) continue;
      const plan = plans.get(k);
      if (plan) {
        // Keep a bullet sign as it was, then the new words.
        drawChars(l.chars.slice(0, plan.slot.start), run);
        const h = l.chars[plan.slot.start]?.h ?? 1;
        plan.lines.forEach((text, i) => {
          const at = plan.geo[i];
          const space = g(plan.font, " ");
          const glyphs = (t: string) => [...t].map((c) => ({ gid: g(plan.font, c), dx: 0 }));
          if (space > 0) run(plan.font, plan.size, h, plan.slot.color, at.x, at.y, glyphs(text));
          else {
            let x = at.x;
            const sp = spaceWidth(g, plan.font, plan.size);
            for (const word of text.split(" ")) {
              run(plan.font, plan.size, h, plan.slot.color, x, at.y, glyphs(word));
              x += wordWidth(g, plan.font, word, plan.size) + sp;
            }
          }
        });
        k = plan.slot.lines[plan.slot.lines.length - 1];
        continue;
      }
      drawChars(l.chars, run);
    }
    appendContent(doc, page.getObject(), ops.join("\n"));
  }
  doc.subsetFonts();
  const out = doc.saveToBuffer("garbage=compact,compress").asUint8Array();
  return { bytes: out, placed: plans.size, missed };
}

type Run = (f: MFont, size: number, h: number, color: number[], x: number, y: number, g: { gid: number; dx: number }[]) => void;

/** Unchanged text: the very same glyphs, each run nudged so every glyph lands on its old spot. */
function drawChars(chars: Char[], run: Run) {
  let i = 0;
  while (i < chars.length) {
    const a = chars[i];
    const glyphs: { gid: number; dx: number }[] = [];
    let expect = a.x;
    let j = i;
    while (j < chars.length) {
      const ch = chars[j];
      if (ch.font.getName() !== a.font.getName() || ch.size !== a.size || ch.h !== a.h || ch.color.join() !== a.color.join() || Math.abs(ch.y - a.y) > 0.01) break;
      // TJ numbers are thousandths of the (scaled) font size; positive moves left.
      glyphs.push({ gid: ch.gid, dx: ((expect - ch.x) / (ch.size * ch.h)) * 1000 });
      expect = ch.r;
      j++;
    }
    run(a.font, a.size, a.h, a.color, a.x, a.y, glyphs);
    i = j;
  }
}

const num = (n: number) => (Math.round(n * 1000) / 1000).toString();
const fill = (c: number[]) => `${c.slice(0, 3).map(num).join(" ")} rg`;

/**
 * Adds fonts to the page's resources on first use; returns the name to use in the content. A font
 * from inside the PDF gets a ToUnicode map built from what its glyphs stood for on the page, so the
 * text still reads (copies, searches, hiring software) the same as before.
 */
function fontResources(doc: PDFDocument, pageObj: import("mupdf").PDFObject, seen: Map<string, Map<number, string>>) {
  let res = pageObj.getInheritable("Resources");
  if (res.isNull()) {
    res = doc.newDictionary();
    pageObj.put("Resources", res);
  } else res = res.resolve();
  let fonts = res.get("Font");
  if (fonts.isNull()) {
    fonts = doc.newDictionary();
    res.put("Font", fonts);
  } else fonts = fonts.resolve();
  // Each glyph carries its own Font wrapper, so fonts are told apart by name.
  const names = new Map<string, string>();
  return (f: MFont) => {
    const key = f.getName();
    let n = names.get(key);
    if (!n) {
      n = `TJB${names.size + 1}`;
      const obj = doc.addFont(f);
      const map = seen.get(key);
      if (!ours.has(f) && map?.size) obj.resolve().put("ToUnicode", doc.addStream(toUnicode(map), {}));
      fonts.put(n, obj);
      names.set(key, n);
    }
    return n;
  };
}

function toUnicode(map: Map<number, string>): string {
  const hex = (s: string) => [...s].map((c) => {
    const cp = c.codePointAt(0)!;
    if (cp < 0x10000) return cp.toString(16).padStart(4, "0");
    const v = cp - 0x10000;
    return ((v >> 10) + 0xd800).toString(16) + ((v & 0x3ff) + 0xdc00).toString(16);
  }).join("");
  const entries = [...map].filter(([, t]) => t).map(([gid, t]) => `<${gid.toString(16).padStart(4, "0")}> <${hex(t)}>`);
  const chunks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) chunks.push(`${Math.min(100, entries.length - i)} beginbfchar\n${entries.slice(i, i + 100).join("\n")}\nendbfchar`);
  return [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /TJB-UCS def /CMapType 2 def",
    "1 begincodespacerange <0000> <FFFF> endcodespacerange",
    ...chunks,
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
}

/** Puts the page's own content inside q/Q, then our text after it. */
function appendContent(doc: PDFDocument, pageObj: import("mupdf").PDFObject, text: string) {
  const old = pageObj.get("Contents");
  const arr = doc.newArray();
  arr.push(doc.addStream("q\n", {}));
  if (old.isArray()) old.forEach((v) => arr.push(v));
  else if (!old.isNull()) arr.push(old);
  arr.push(doc.addStream("\nQ\n", {}));
  arr.push(doc.addStream(text, {}));
  pageObj.put("Contents", arr);
}
