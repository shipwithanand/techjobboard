// Reads a resume in the browser and turns it into a profile.
// Nothing is uploaded: the file is read with the File API and parsed locally.
import { findSkills } from "./skills";
import type { Level, Profile, WorkSetting } from "./types";

export async function readResumeText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (name.endsWith(".docx")) {
    const { unzipSync, strFromU8 } = await import("fflate");
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => f.name === "word/document.xml" });
    const xml = files["word/document.xml"];
    if (!xml) throw new Error("That .docx file looks empty or damaged.");
    return strFromU8(xml)
      .replace(/<\/w:p>/g, "\n")
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  }
  if (name.endsWith(".txt") || name.endsWith(".md") || file.type.startsWith("text/")) return file.text();
  throw new Error("Please use a PDF, Word (.docx) or text file.");
}

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";

/** Best guess at years of experience: an explicit "N years" claim, else the span of work dates. */
export function guessYears(text: string, now = new Date()): number {
  const claims = [...text.matchAll(/(\d{1,2})\+?\s*(?:years|yrs)(?:\s+of)?\s+(?:professional\s+|industry\s+|software\s+)?experience/gi)].map((m) => Number(m[1]));
  if (claims.length) return Math.min(40, Math.max(...claims));
  const range = new RegExp(`(?:(?:${MONTHS})[a-z]*\\.?\\s+)?((?:19|20)\\d{2})\\s*(?:-|–|—|to)\\s*(?:(?:(?:${MONTHS})[a-z]*\\.?\\s+)?((?:19|20)\\d{2})|present|current|now)`, "gi");
  const spans = [...text.matchAll(range)].map((m) => [Number(m[1]), m[2] ? Number(m[2]) : now.getFullYear()]);
  if (!spans.length) return 0;
  const start = Math.min(...spans.map((s) => s[0]));
  const end = Math.max(...spans.map((s) => s[1]));
  return Math.max(0, Math.min(40, end - start));
}

export function levelFromYears(years: number, text = ""): Level {
  if (/\b(staff|principal|distinguished)\s+(software\s+)?engineer/i.test(text) || years >= 9) return "Staff+";
  if (/\bsenior\b|\bsr\.?\s/i.test(text) || years >= 5) return "Senior";
  if (years >= 2) return "Mid";
  return "New grad";
}

export function guessSetting(text: string): WorkSetting | "" {
  if (/open to remote|remote only|prefer remote|seeking remote/i.test(text)) return "Remote";
  return "";
}

export function profileFromText(text: string, fileName: string): Profile {
  const years = guessYears(text);
  return {
    fileName,
    uploadedAt: Date.now(),
    skills: findSkills(text),
    years,
    level: levelFromYears(years, text.slice(0, 1500)),
    setting: guessSetting(text),
    minPay: 0,
  };
}
