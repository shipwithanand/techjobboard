// Resume tailoring (FEATURES.resumeTailor): shared shapes for the browser and the server.
//
// A resume is kept as a list of blocks (one per paragraph or line) with enough style to draw it
// again in the person's own layout: font, size, bold, color, alignment. Blocks come from the
// person's file when they upload it (lib/tailor/docx.ts for Word, lib/tailor/pdf-layout.ts for PDF)
// and are stored next to the file. The AI rewrites blocks by id; nothing else about the file changes.

export type BlockKind = "name" | "contact" | "heading" | "role" | "bullet" | "line";

export interface BlockStyle {
  /** Font name as written in the file (e.g. "Georgia"), or "" when unknown. */
  font: string;
  serif: boolean;
  /** Points. */
  size: number;
  bold: boolean;
  italic: boolean;
  /** "#rrggbb", or "" for black. */
  color: string;
  align: "left" | "center" | "right";
  /** All capitals (headings often are). */
  caps: boolean;
}

export interface Block {
  /** "b0", "b1", … in reading order. */
  id: string;
  kind: BlockKind;
  /** A tab splits a line into a left and a right part (e.g. "Company · Title\tNew York · 2022 – Now"). */
  text: string;
  style: BlockStyle;
  /** Word files: index of the paragraph in word/document.xml this block came from. */
  p?: number;
}

/** What a stored resume file is, for the layout choice. "text" = pasted or .txt: clean template only. */
export type ResumeKind = "docx" | "pdf" | "text";

export interface ResumeMeta {
  name: string;
  kind: ResumeKind;
  size: number;
  uploadedAt: string;
}

export type Change = "same" | "reworded" | "added" | "moved";

/** One block of a tailored resume. `was` is the person's original text (for "Was:" and Undo). */
export interface OutBlock extends Block {
  change: Change;
  was?: string;
}

export interface Tailored {
  jobId: number;
  blocks: OutBlock[];
  /** Skills and keywords from the job that are now in the resume. */
  keywords: string[];
  /** Job skills and keywords the resume doesn't show. Shown as "add only if true"; never written in. */
  gaps?: string[];
  coverNote: string;
  createdAt: string;
}

export type Layout = "theirs" | "ours";

export const DEFAULT_STYLE: BlockStyle = { font: "", serif: false, size: 10.5, bold: false, italic: false, color: "", align: "left", caps: false };

export const BULLET_RE = /^\s*[•●▪■◦○‣∙·\-–—*]\s+/;

/** Counts shown above the tailored resume. */
export function changeCounts(blocks: OutBlock[]) {
  return {
    reworded: blocks.filter((b) => b.change === "reworded").length,
    added: blocks.filter((b) => b.change === "added").length,
    moved: blocks.filter((b) => b.change === "moved").length,
  };
}

/** Plain text of a resume, one block per line (tabs become " · "). */
export const blocksText = (blocks: Pick<Block, "text">[]) => blocks.map((b) => b.text.replace(/\t+/g, " · ")).join("\n");

const KINDS = new Set<BlockKind>(["name", "contact", "heading", "role", "bullet", "line"]);
const CHANGES = new Set<Change>(["same", "reworded", "added", "moved"]);

/** Checks blocks sent by a browser; returns null when they don't look like a resume. */
export function cleanBlocks(input: unknown, max = 400): OutBlock[] | null {
  if (!Array.isArray(input) || !input.length || input.length > max) return null;
  const out: OutBlock[] = [];
  for (const x of input as Record<string, unknown>[]) {
    if (!x || typeof x !== "object") return null;
    const s = (x.style ?? {}) as Record<string, unknown>;
    const kind = KINDS.has(x.kind as BlockKind) ? (x.kind as BlockKind) : "line";
    const text = String(x.text ?? "").slice(0, 1200);
    const id = String(x.id ?? "").slice(0, 12);
    if (!id) return null;
    const b: OutBlock = {
      id,
      kind,
      text,
      style: {
        font: String(s.font ?? "").replace(/[^\w .-]/g, "").slice(0, 60),
        serif: !!s.serif,
        size: Math.max(5, Math.min(40, Number(s.size) || 10.5)),
        bold: !!s.bold,
        italic: !!s.italic,
        color: /^#[0-9a-f]{6}$/i.test(String(s.color ?? "")) ? String(s.color) : "",
        align: s.align === "center" || s.align === "right" ? s.align : "left",
        caps: !!s.caps,
      },
      change: CHANGES.has(x.change as Change) ? (x.change as Change) : "same",
    };
    if (Number.isSafeInteger(x.p) && (x.p as number) >= 0) b.p = x.p as number;
    if (typeof x.was === "string") b.was = x.was.slice(0, 1200);
    out.push(b);
  }
  return out;
}
