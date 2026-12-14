// Draws a tailored resume as a real PDF file (letter size), in the browser, with pdf-lib.
// "theirs": each block's own size, weight, color, alignment and serif/sans look (PDF's built-in
// Times or Helvetica stand in for the person's font). "ours": the plain one-column template.
import type { Block, Layout } from "./types";

const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const safe = (s: string) =>
  s
    .replace(/[→⇒]/g, "->")
    .replace(/[✓✔]/g, "")
    .replace(/[‐‑‒]/g, "-")
    .replace(/ /g, " ")
    .split("")
    .filter((c) => c.charCodeAt(0) < 256 || WIN_ANSI_EXTRA.includes(c))
    .join("");

const hex = (h: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  const n = m ? parseInt(m[1], 16) : 0x111111;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] as const;
};

export async function resumePdf(blocks: Block[], layout: Layout, title: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("TechJobBoard");
  const F = {
    sans: [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold), await doc.embedFont(StandardFonts.HelveticaOblique), await doc.embedFont(StandardFonts.HelveticaBoldOblique)],
    serif: [await doc.embedFont(StandardFonts.TimesRoman), await doc.embedFont(StandardFonts.TimesRomanBold), await doc.embedFont(StandardFonts.TimesRomanItalic), await doc.embedFont(StandardFonts.TimesRomanBoldItalic)],
  };
  const W = 612;
  const H = 792;
  const M = layout === "ours" ? 52 : 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const newPageIfNeeded = (need: number) => {
    if (y - need < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };

  for (const b of blocks) {
    const s = b.style;
    let size: number;
    let bold: boolean;
    let italic = false;
    let color = rgb(0.07, 0.07, 0.07);
    let serif = false;
    let align = "left" as Block["style"]["align"];
    let caps = false;
    let before = 0;
    let after = 2;
    let rule = false;
    if (layout === "ours") {
      size = { name: 20, contact: 9.5, heading: 10, role: 10.5, bullet: 10.5, line: 10.5 }[b.kind];
      bold = b.kind === "name" || b.kind === "heading" || b.kind === "role";
      caps = b.kind === "heading";
      rule = b.kind === "heading";
      before = b.kind === "heading" ? 12 : b.kind === "role" ? 6 : 0;
      after = b.kind === "heading" ? 7 : b.kind === "name" ? 4 : 2.5;
      if (b.kind === "contact") color = rgb(0.2, 0.2, 0.2);
    } else {
      size = Math.max(7, Math.min(32, s.size || 10.5));
      bold = s.bold;
      italic = s.italic;
      serif = s.serif;
      align = s.align;
      caps = s.caps;
      if (s.color) color = rgb(...hex(s.color));
      before = b.kind === "heading" ? 10 : b.kind === "role" ? 5 : 0;
      after = b.kind === "heading" ? 5 : b.kind === "name" ? 4 : 2.5;
    }
    const font = (serif ? F.serif : F.sans)[(bold ? 1 : 0) + (italic ? 2 : 0)];
    const lead = size * 1.28;
    const text = safe(caps ? b.text.toUpperCase() : b.text);
    const indent = b.kind === "bullet" ? 14 : 0;
    const maxW = W - 2 * M - indent;
    y -= before;

    const [left, right] = text.split(/\t+/);
    if (right != null && b.kind !== "bullet") {
      // A line with a right part (dates): left text wraps in the space the right part leaves.
      const rFont = (serif ? F.serif : F.sans)[italic ? 2 : 0];
      const rw = rFont.widthOfTextAtSize(right, size);
      const lines = wrap(left, font, size, maxW - rw - 12);
      newPageIfNeeded(lead * lines.length);
      page.drawText(right, { x: W - M - rw, y: y - size, size, font: rFont, color });
      for (const l of lines) {
        page.drawText(l, { x: M, y: y - size, size, font, color });
        y -= lead;
      }
    } else {
      const lines = wrap(text.replace(/\t+/g, "  "), font, size, maxW);
      newPageIfNeeded(lead * Math.min(lines.length, 2));
      lines.forEach((l, i) => {
        newPageIfNeeded(lead);
        const w = font.widthOfTextAtSize(l, size);
        const x = align === "center" ? (W - w) / 2 : align === "right" ? W - M - w : M + indent;
        if (b.kind === "bullet" && i === 0) page.drawText("•", { x: M + 3, y: y - size, size, font: F.sans[0], color });
        page.drawText(l, { x, y: y - size, size, font, color });
        y -= lead;
      });
    }
    if (rule) {
      page.drawLine({ start: { x: M, y: y + 1 }, end: { x: W - M, y: y + 1 }, thickness: 0.9, color: rgb(0.07, 0.07, 0.07) });
      y -= 2;
    }
    y -= after;
  }
  return doc.save();
}

function wrap(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/ +/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}
