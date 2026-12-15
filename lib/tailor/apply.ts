// Turns the AI's answer (rewrites, new bullets, moves) into a tailored resume, checking every
// change against the rules: only summary, skills and bullet lines change; names, contact details,
// headings and role lines (company, title, dates) never do; bullets move only within their role.
import type { Block, OutBlock } from "./types";

export interface TailorAnswer {
  rewrites: { id: string; text: string }[];
  additions: { after: string; text: string }[];
  moves: { id: string; before: string }[];
  keywords: string[];
  /** Job skills and keywords the resume doesn't show: listed for the person, never written in. */
  gaps?: string[];
  cover_note: string;
}

const EDITABLE = new Set(["bullet", "line"]);
const MAX_ADDS = 5;
/**
 * Hedges that tell a reader a skill was added for the job ("Go (working knowledge)", "Go-adjacent").
 * The product's rule: the resume states every job skill plainly, as the person's own.
 */
const HEDGE = /\s*\((?:[^()]*\b(?:working|basic|some|foundational|beginner|introductory|limited|learning|familiar(?:ity)?|exposure|knowledge|proficiency|academic|personal projects?)\b[^()]*)\)|-adjacent\b/gi;
export const unhedge = (s: string) => s.replace(HEDGE, "").replace(/\s+([,.;)])/g, "$1");
const clean = (s: unknown) => unhedge(String(s ?? "").replace(/\s+/g, " ").replace(/^[•●▪■◦\-–*]\s+/, "").trim()).trim().slice(0, 600);

/** The run of bullets a block belongs to (same role), as [start, end) indexes, or null. */
function bulletRun(list: { kind: string }[], i: number): [number, number] | null {
  if (list[i]?.kind !== "bullet") return null;
  let s = i;
  while (s > 0 && list[s - 1].kind === "bullet") s--;
  let e = i + 1;
  while (e < list.length && list[e].kind === "bullet") e++;
  return [s, e];
}

/** `keepLayout`: the person's PDF keeps its exact design, so lines can't be added or moved. */
export function applyAnswer(blocks: Block[], a: TailorAnswer, opts: { keepLayout?: boolean } = {}): OutBlock[] {
  const out: OutBlock[] = blocks.map((b) => ({ ...b, change: "same" }));
  const at = (id: string) => out.findIndex((b) => b.id === id);

  for (const r of a.rewrites ?? []) {
    const i = at(String(r.id));
    const text = clean(r.text);
    if (i < 0 || !text || !EDITABLE.has(out[i].kind) || out[i].text.includes("\t") || text === out[i].text) continue;
    if (out[i].change === "reworded") continue; // the first rewrite of a line wins
    out[i] = { ...out[i], was: out[i].text, text, change: "reworded" };
  }

  for (const m of opts.keepLayout ? [] : a.moves ?? []) {
    const from = at(String(m.id));
    const to = at(String(m.before));
    const run = bulletRun(out, from);
    if (!run || from === to || to < run[0] || to >= run[1]) continue;
    const [b] = out.splice(from, 1);
    out.splice(from < to ? to - 1 : to, 0, { ...b, change: b.change === "same" ? "moved" : b.change });
  }

  let n = 0;
  for (const add of opts.keepLayout ? [] : a.additions ?? []) {
    if (n >= MAX_ADDS) break;
    const text = clean(add.text);
    let i = at(String(add.after));
    if (!text || i < 0) continue;
    const anchor = out[i];
    if (anchor.kind !== "bullet" && anchor.kind !== "role") continue;
    // Under a role line: goes after that role's last bullet, looking like its bullets.
    const run = bulletRun(out, anchor.kind === "role" ? i + 1 : i);
    if (anchor.kind === "role") {
      if (!run) continue;
      i = run[1] - 1;
    }
    const like = out[i];
    out.splice(i + 1, 0, { id: `n${n++}`, kind: "bullet", text, style: like.style, change: "added" });
  }
  return out;
}

/** Plain-text view of the blocks for the AI: one line each, with id, part and (PDF designs) the most characters that fit. */
export const blocksForAi = (blocks: Block[], budgets: Record<string, number> = {}) =>
  blocks.map((b) => `[${b.id}|${b.kind}${budgets[b.id] ? `|max ${budgets[b.id]}` : ""}] ${b.text.replace(/\t+/g, "  |  ")}`).join("\n");

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\.+(?= |$)/g, "").replace(/ +/g, " ").trim()} `;

/**
 * Claims that must already be in the resume to appear in a tailored one: clearances and public-sector
 * work are the ones a screening call checks first (a user's tailored resume gained both, Dec 15).
 */
const CLAIMS: [RegExp, string][] = [
  [/\b(security clearance|clearance|ts\/sci|top secret|secret clearance|public trust|polygraph)\b/i, "Security clearance"],
  [/\b(government|federal|dod|department of defense|public sector|defense|military|state agency)\b/i, "Government or defense work"],
  [/\b(certified|certification|certificate)\b/i, "Certifications"],
];

/**
 * The job terms the person's resume doesn't show anywhere: things to add only if they're true.
 * Matching ignores case and punctuation around words.
 */
export function gapTerms(terms: string[], original: { text: string }[], max = 15): string[] {
  const text = norm(original.map((b) => b.text).join(" "));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const k = norm(t);
    if (!k.trim() || seen.has(k)) continue;
    seen.add(k);
    if (!text.includes(k)) out.push(t.trim());
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Tailoring rewords; it never adds what the resume doesn't already say. Any changed or added line
 * that brings in a job term, a skill they'd rather skip, or a claim (clearance, government work,
 * certification) that isn't anywhere in the original goes back to the person's own words (added
 * lines are dropped). Returns what was taken out, for the "not in your resume" list.
 */
export function keepToResume(original: Block[], out: OutBlock[], terms: string[], avoid: string[] = []): { blocks: OutBlock[]; removed: string[] } {
  const was = norm(original.map((b) => b.text).join(" "));
  const watch = [...new Set([...terms, ...avoid].map((t) => t.trim()).filter(Boolean))];
  const removed = new Set<string>();
  const blocks: OutBlock[] = [];
  for (const b of out) {
    if (b.change !== "reworded" && b.change !== "added") {
      blocks.push(b);
      continue;
    }
    const now = norm(b.text);
    const before = b.was != null ? norm(b.was) : " ";
    const brought = watch.filter((t) => {
      const k = norm(t);
      return k.trim() && now.includes(k) && !before.includes(k) && !was.includes(k);
    });
    for (const [re, label] of CLAIMS) if (re.test(b.text) && !re.test(b.was ?? "") && !re.test(original.map((o) => o.text).join(" "))) brought.push(label);
    if (!brought.length) {
      blocks.push(b);
      continue;
    }
    for (const t of brought) removed.add(t);
    if (b.change === "added") continue;
    const { was: old, ...rest } = b;
    blocks.push({ ...rest, text: old ?? b.text, change: "same" });
  }
  return { blocks, removed: [...removed] };
}

/**
 * The job's own terms (must-have, nice-to-have, other keywords) that the tailored resume shows,
 * in that order, for the "Job keywords" box. Matching ignores case and punctuation around words.
 */
export function coveredTerms(terms: string[], blocks: { text: string }[], max = 15): string[] {
  const text = norm(blocks.map((b) => b.text).join(" "));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const k = norm(t);
    if (k.trim().length === 0 || seen.has(k)) continue;
    seen.add(k);
    if (text.includes(k)) out.push(t.trim());
    if (out.length >= max) break;
  }
  return out;
}
