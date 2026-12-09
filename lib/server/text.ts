// Turning job-description HTML into plain text and labelled sections.

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", hellip: "…", bull: "•", middot: "·", trade: "™", reg: "®", copy: "©", zwj: "", zwnj: "",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export type Block = { kind: "heading" | "bullet" | "text"; text: string };

/** HTML to a flat list of headings, bullets and paragraphs. */
export function htmlToBlocks(html: string): Block[] {
  let s = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    // A paragraph that is only bold text reads as a heading.
    .replace(/<p[^>]*>\s*<(strong|b)[^>]*>([\s\S]*?)<\/\1>\s*(<br\s*\/?>)?\s*<\/p>/gi, "\n\u0001$2\n")
    .replace(/<h[1-6][^>]*>/gi, "\n\u0001")
    .replace(/<li[^>]*>/gi, "\n\u0002")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|section|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s).replace(/[ \t ]+/g, " ");
  const out: Block[] = [];
  for (let line of s.split("\n")) {
    let kind: Block["kind"] = "text";
    if (line.includes("\u0001")) kind = "heading";
    if (line.includes("\u0002")) kind = "bullet";
    line = line.replace(/[\u0001\u0002]/g, "").trim();
    if (!line) continue;
    if (kind === "text" && /^[•·▪●◦\-*–]\s+/.test(line)) {
      kind = "bullet";
      line = line.replace(/^[•·▪●◦\-*–]\s+/, "");
    }
    // Short line ending with a colon, or matching a known section name, is a heading.
    if (kind === "text" && line.length <= 70 && (/:$/.test(line) || sectionOf(line) !== null) && !/[.!?]$/.test(line)) kind = "heading";
    out.push({ kind, text: line });
  }
  return out;
}

export type Section = "about" | "responsibilities" | "requirements" | "preferred" | "benefits" | "pay";

const SECTION_RULES: [Section, RegExp][] = [
  ["preferred", /nice[- ]to[- ]have|preferred|bonus|plus(es)?\b|extra credit|stand out|even better/i],
  ["pay", /salary|compensation|pay (range|transparency)|base pay/i],
  ["benefits", /benefit|perks|what we offer|why (join|work)|we offer/i],
  ["responsibilities", /responsibilit|what you('|’)?ll (do|work on|be doing)|what you will do|the role|your (impact|role|day)|in this role|day[- ]to[- ]day|you will (be|do|work)|what you do|key duties|the job|how you('|’)ll|what you('|’)ll own/i],
  ["requirements", /qualification|requirement|what you('|’)?ll need|you have|who you are|you bring|what we('|’)re looking for|we('|’)re looking for|you might be|about you|skills|experience|must have|ideal candidate/i],
  ["about", /about (us|the company|the team)|who we are|our (mission|company|team)/i],
];

export function sectionOf(heading: string): Section | null {
  if (heading.length > 80) return null;
  for (const [sec, re] of SECTION_RULES) if (re.test(heading)) return sec;
  return null;
}

export interface Sections {
  responsibilities: string[];
  requirements: string[];
  preferred: string[];
  /** All text, for skill and pay detection. */
  text: string;
  /** Text of each section, joined. */
  bySection: Partial<Record<Section | "other", string>>;
}

export function splitSections(html: string): Sections {
  const blocks = htmlToBlocks(html);
  const res: Sections = { responsibilities: [], requirements: [], preferred: [], text: "", bySection: {} };
  let cur: Section | "other" = "other";
  for (const b of blocks) {
    if (b.kind === "heading") {
      cur = sectionOf(b.text) ?? "other";
      continue;
    }
    res.bySection[cur] = (res.bySection[cur] ?? "") + b.text + "\n";
    if (b.kind === "bullet" && b.text.length >= 8) {
      const item = b.text.length > 300 ? b.text.slice(0, 297).trimEnd() + "…" : b.text;
      if (cur === "responsibilities") res.responsibilities.push(item);
      else if (cur === "requirements") res.requirements.push(item);
      else if (cur === "preferred") res.preferred.push(item);
    }
  }
  res.text = blocks.map((b) => b.text).join("\n");
  return res;
}
