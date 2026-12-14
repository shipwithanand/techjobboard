// PDF resumes for tailoring (browser only): read each line with its look (font, size, bold,
// color, centered) so the tailored resume can be drawn as a close match of the person's design.
// A PDF can't be edited cleanly, so "your layout" for PDFs is a rebuild, not the same file.
import { BULLET_RE, DEFAULT_STYLE, type Block, type BlockStyle } from "./types";
import { classify } from "./docx";

const SERIF = /georgia|times|garamond|cambria|merriweather|serif|book|palatino|baskerville|caslon|didot|bodoni|charter|minion|playfair|lora|crimson|tinos|liberationserif/i;
const LONE_BULLET = /^\s*([•●▪■◦○‣∙·\-–*]|[-])\s*$/;

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
  font: string;
}

interface Line {
  page: number;
  y: number;
  x: number;
  right: number;
  text: string;
  bullet: boolean;
  /** Bullet guessed from indentation (no bullet character): may be a wrapped line instead. */
  guessed?: boolean;
  style: BlockStyle;
}

/** "AAAAAA+TimesNewRomanPS-BoldMT" -> Times New Roman, bold. */
export function cleanFontName(raw: string): { family: string; bold: boolean; italic: boolean } {
  const n = raw.replace(/^[A-Z]{6}\+/, "");
  const [base, ...rest] = n.split(/[-,]/);
  const family = base
    .replace(/(PSMT|PS|MT)$/, "")
    .replace(/(\d+pt)$/i, "")
    .replace(/(ExtraLight|Light|Thin|Medium|SemiBold|DemiBold|Bold|ExtraBold|Black|Heavy|Regular|Italic|Oblique|Book)+$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();
  const style = [base, ...rest].join(" ");
  return { family, bold: /bold|black|heavy|semibold|demi/i.test(style), italic: /italic|oblique/i.test(style) };
}

const toHex = (args: unknown[]): string => {
  if (typeof args[0] === "string") return args[0].toLowerCase();
  const n = args.map(Number);
  const k = n.every((v) => v <= 1) ? 255 : 1;
  return "#" + n.slice(0, 3).map((v) => Math.round(v * k).toString(16).padStart(2, "0")).join("");
};

/** Lines of a PDF resume with their look, merged into paragraphs and bullets. */
export async function pdfBlocks(bytes: Uint8Array): Promise<Block[]> {
  const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
  const { OPS } = await getResolvedPDFJS();
  const pdf = await getDocumentProxy(bytes, { fontExtraProperties: true });
  const lines: Line[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 4); n++) {
    const page = await pdf.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const [content, ops] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    // The color each font draws in most (names, headings and body text usually have one each).
    const colors = new Map<string, Map<string, number>>();
    let fill = "#000000";
    let font = "";
    ops.fnArray.forEach((fn, i) => {
      const args = ops.argsArray[i] as unknown[];
      if (fn === OPS.setFillRGBColor) fill = toHex(args);
      else if (fn === OPS.setFillGray) fill = toHex([args[0], args[0], args[0]]);
      else if (fn === OPS.setFont) font = String(args[0]);
      else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        const m = colors.get(font) ?? new Map<string, number>();
        m.set(fill, (m.get(fill) ?? 0) + 1);
        colors.set(font, m);
      }
    });
    const colorOf = (f: string) => {
      const m = colors.get(f);
      if (!m) return "";
      const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
      // Near-black counts as plain black.
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(best.slice(i, i + 2), 16));
      return Math.max(r, g, b) < 0x48 ? "" : best;
    };
    const fontInfo = (f: string) => {
      let name = "";
      try {
        name = (page.commonObjs.get(f) as { name?: string } | undefined)?.name ?? "";
      } catch {
        /* not loaded */
      }
      const fam = (content.styles as Record<string, { fontFamily?: string }>)[f]?.fontFamily ?? "";
      return { ...cleanFontName(name || fam), generic: fam };
    };
    const items: Item[] = [];
    for (const it of content.items as { str?: string; transform: number[]; width: number; fontName: string }[]) {
      if (typeof it.str !== "string" || !it.str.trim()) continue;
      const size = Math.hypot(it.transform[2], it.transform[3]);
      items.push({ str: it.str, x: it.transform[4], y: view.height - it.transform[5], w: it.width, size, font: it.fontName });
    }
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: Item[][] = [];
    for (const it of items) {
      const row = rows.find((r) => Math.abs(r[0].y - it.y) < Math.max(2, it.size * 0.35));
      if (row) row.push(it);
      else rows.push([it]);
    }
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      let bullet = false;
      if (LONE_BULLET.test(row[0].str) && row.length > 1) {
        bullet = true;
        row.shift();
      }
      let text = "";
      let prevEnd = row[0].x;
      for (const it of row) {
        const gap = it.x - prevEnd;
        if (text && gap > it.size * 2.5) text += "\t";
        else if (text && gap > it.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += " ";
        text += it.str;
        prevEnd = it.x + it.w;
      }
      text = text.replace(/[  ]+/g, " ").replace(/ ?\t ?/g, "\t").trim();
      // Letter-spaced headings come out as "S U M M A R Y".
      if (/^(\S{1,2} ){3,}\S{1,2}$/.test(text)) text = text.replace(/ /g, "");
      if (!text) continue;
      if (BULLET_RE.test(text)) bullet = true;
      const main = row.reduce((a, b) => (b.str.length > a.str.length ? b : a), row[0]);
      const info = fontInfo(main.font);
      const x = row[0].x;
      const right = row[row.length - 1].x + row[row.length - 1].w;
      const center = (x + right) / 2;
      const style: BlockStyle = {
        ...DEFAULT_STYLE,
        font: info.family,
        serif: SERIF.test(info.family) || /serif/i.test(info.generic) && !/sans/i.test(info.generic),
        size: Math.round(main.size * 2) / 2,
        bold: info.bold,
        italic: info.italic,
        color: colorOf(main.font),
        align: Math.abs(center - view.width / 2) < 12 && right - x < view.width * 0.75 && !text.includes("\t") ? "center" : "left",
        caps: text.length > 3 && text === text.toUpperCase() && /[A-Z]/.test(text),
      };
      lines.push({ page: n, y: main.y, x, right, text, bullet, style });
    }
  }
  // Bullets drawn as shapes leave no text: an indented line that starts a paragraph is a bullet.
  const xs = new Map<number, number>();
  for (const l of lines) xs.set(Math.round(l.x), (xs.get(Math.round(l.x)) ?? 0) + 1);
  const margin = Math.min(...[...xs.entries()].filter(([, c]) => c >= 3).map(([x]) => x), Infinity);
  if (Number.isFinite(margin)) for (const l of lines) if (!l.bullet && l.style.align === "left" && l.x > margin + 6 && l.x < margin + 40) l.bullet = l.guessed = true;
  // Join wrapped lines back into one paragraph or bullet.
  const widest = Math.max(...lines.map((l) => l.right - l.x), 1);
  const merged: Line[] = [];
  for (const l of lines) {
    const prev = merged[merged.length - 1];
    const same = prev && prev.page === l.page && Math.abs(prev.style.size - l.style.size) < 0.6 && prev.style.bold === l.style.bold && prev.style.font === l.style.font;
    const close = prev && l.y - prev.y < l.style.size * 1.75;
    const fullPrev = prev && prev.right - prev.x > widest * 0.6 && !prev.text.includes("\t");
    const label = /^[A-Z][\w &/+.()-]{1,30}:\s/.test(l.text) || (/[.!?]$/.test(prev?.text ?? "") && /^[A-Z]/.test(l.text));
    const wrapped = !label && (!l.bullet || (l.guessed && prev?.bullet && Math.abs(l.x - prev.x) < 3 && !/[.!?;]$/.test(prev.text)));
    if (same && close && fullPrev && wrapped && !l.text.includes("\t") && prev.style.align === l.style.align && (prev.bullet ? l.x > prev.x - 2 : Math.abs(l.x - prev.x) < 4)) {
      // An indented line under a guessed bullet that reads as its second line.
      prev.text += (prev.text.endsWith("-") ? "" : " ") + l.text;
      prev.right = Math.max(prev.right, l.right);
      prev.y = l.y;
    } else merged.push({ ...l });
  }
  return classify(merged.map((l) => ({ text: l.text, style: l.style, list: l.bullet })));
}
