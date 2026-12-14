"use client";
// Resume tailoring in the browser: read a resume file's lines and look, save it, and make the
// downloads (Word and PDF) from a tailored resume.
import type { Block, Layout, OutBlock, ResumeKind, ResumeMeta, Tailored } from "./types";

export function kindOf(file: File): ResumeKind | null {
  const n = file.name.toLowerCase();
  if (n.endsWith(".pdf") || file.type === "application/pdf") return "pdf";
  if (n.endsWith(".docx")) return "docx";
  if (n.endsWith(".txt") || n.endsWith(".md") || file.type.startsWith("text/")) return "text";
  return null;
}

export async function fileBlocks(kind: ResumeKind, bytes: Uint8Array): Promise<Block[]> {
  if (kind === "docx") return (await import("./docx")).docxBlocks(bytes);
  // A copy: pdf.js hands the buffer to its worker, which empties the caller's bytes (the file we then save).
  if (kind === "pdf") return (await import("./pdf-layout")).pdfBlocks(bytes.slice());
  return (await import("./docx")).textBlocks(new TextDecoder().decode(bytes));
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Saves a resume (a file, or pasted text) as the person's one current resume. */
export async function saveResumeFile(input: File | { text: string; name: string }): Promise<ResumeMeta> {
  let kind: ResumeKind;
  let bytes: Uint8Array;
  let name: string;
  if (input instanceof File) {
    const k = kindOf(input);
    if (!k) throw new Error("Please use a PDF, Word (.docx) or text file.");
    if (input.size > 3 * 1024 * 1024) throw new Error("Resumes up to 3 MB, please.");
    kind = k;
    bytes = new Uint8Array(await input.arrayBuffer());
    name = input.name;
  } else {
    kind = "text";
    bytes = new TextEncoder().encode(input.text);
    name = input.name;
  }
  const blocks = await fileBlocks(kind, bytes);
  if (blocks.length < 3) throw new Error("We couldn't find text in that file. If it's a scanned PDF, try a .docx instead.");
  const res = await fetch("/api/profile/resume/file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, kind, data: base64(bytes), blocks }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "We couldn't save that resume just now.");
  return d.resume as ResumeMeta;
}

function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const fileName = (who: string, company: string, ext: string) =>
  `${[who || "Resume", company].filter(Boolean).join(" - ").replace(/[^\w .-]/g, "").trim() || "Resume"}.${ext}`;

/** Word file: their own file with the new words (Word uploads, their layout), or the clean template. */
export async function downloadWord(t: Tailored, layout: Layout, resume: ResumeMeta, company: string) {
  const { cleanDocx, editDocx } = await import("./docx");
  const who = t.blocks.find((b) => b.kind === "name")?.text ?? "";
  let bytes: Uint8Array;
  if (layout === "theirs" && resume.kind === "docx") {
    const res = await fetch("/api/profile/resume/file?download=1");
    if (!res.ok) throw new Error("We couldn't open your Word file just now.");
    bytes = editDocx(new Uint8Array(await res.arrayBuffer()), t.blocks);
  } else bytes = cleanDocx(t.blocks);
  download(bytes, fileName(who, company, "docx"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

/**
 * PDF: for a PDF upload in "Your layout", their own PDF with the new words in place (made on the
 * server); if that can't be done, a rebuild that looks like it. Returns how many rewritten lines
 * didn't fit and kept their old words (0 for the rebuild).
 */
export async function downloadPdf(t: Tailored, layout: Layout, company: string, resume?: ResumeMeta | null): Promise<number> {
  const who = t.blocks.find((b) => b.kind === "name")?.text ?? "";
  if (layout === "theirs" && resume?.kind === "pdf") {
    const res = await fetch("/api/tailor/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blocks: t.blocks }) }).catch(() => null);
    if (res?.ok) {
      download(new Uint8Array(await res.arrayBuffer()), fileName(who, company, "pdf"), "application/pdf");
      return Number(res.headers.get("X-Tailor-Missed") ?? 0) || 0;
    }
  }
  const { resumePdf } = await import("./pdf-out");
  download(await resumePdf(t.blocks, layout, `${who} resume`), fileName(who, company, "pdf"), "application/pdf");
  return 0;
}

/** Words added to a line (for green marks), when the change only adds words; null otherwise. */
export function addedWords(was: string, now: string): { text: string; added: boolean }[] | null {
  const a = was.split(/(\s+)/);
  const b = now.split(/(\s+)/);
  // Longest common subsequence over words and spaces.
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { text: string; added: boolean }[] = [];
  let i = 0;
  let j = 0;
  let removed = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ text: b[j], added: false });
      i++;
      j++;
    } else if (j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])) out.push({ text: b[j++], added: true });
    else {
      if (a[i].trim()) removed++;
      i++;
    }
  }
  return removed <= 1 ? out : null;
}

export const plainText = (blocks: OutBlock[]) =>
  blocks.map((b) => (b.kind === "bullet" ? `• ${b.text}` : b.kind === "heading" ? `\n${b.text.toUpperCase()}` : b.text.replace(/\t+/g, "   "))).join("\n").trim();
