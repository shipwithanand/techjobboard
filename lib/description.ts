// Job descriptions are stored as plain lines (headings, bullets and paragraphs flattened by
// lib/server/text.ts). This puts readable structure back for the job page: short "Heading:" lines
// and known section names become headings, lines we saved as bullets become lists.

export type DescBlock = { kind: "h"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] };

const SECTION = /^(about|responsibilit|requirement|qualification|what you|who you|you (will|have|bring)|your (role|impact|day)|the role|in this role|benefits|perks|compensation|salary|pay|nice[- ]to[- ]have|preferred|bonus|we offer|why join|how you|our (team|mission)|location|equal opportunit)/i;
const BULLET = /^[•·▪●◦\-*–]\s+/;

const norm = (s: string) => s.replace(/\s+/g, " ").replace(/…$/, "").trim().toLowerCase();

function isHeading(line: string): boolean {
  if (line.length > 70 || /[.!?]$/.test(line)) return false;
  return /:$/.test(line) || SECTION.test(line);
}

/** Paragraphs, headings and bullet lists from the stored description. `bullets` = list items we already know about. */
export function descriptionBlocks(text: string, bullets: string[] = []): DescBlock[] {
  // Saved list items are cut at 300 characters; match on their start.
  const known = bullets.map((b) => norm(b).slice(0, 120)).filter((b) => b.length >= 8);
  const isKnown = (l: string) => {
    const n = norm(l);
    return known.some((k) => n.startsWith(k));
  };
  const out: DescBlock[] = [];
  const lines = text.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  for (const raw of lines) {
    const bullet = BULLET.test(raw) || isKnown(raw);
    const line = raw.replace(BULLET, "");
    const last = out[out.length - 1];
    if (bullet) {
      if (last?.kind === "ul") last.items.push(line);
      else out.push({ kind: "ul", items: [line] });
    } else if (isHeading(line)) {
      out.push({ kind: "h", text: line.replace(/:$/, "") });
    } else if (last?.kind === "ul" && isListy(line)) {
      // A short line right after a list, written like the other items, joins it.
      last.items.push(line);
    } else {
      out.push({ kind: "p", text: line });
    }
  }
  // A heading with nothing after it is noise.
  return out.filter((b, i) => b.kind !== "h" || (out[i + 1] && out[i + 1].kind !== "h"));
}

// Short and starts like a list item ("5+ years...", "Experience with...", lowercase start).
const isListy = (l: string) => l.length < 120 && (/^[a-z\d]/.test(l) || /^(experience|strong|deep|solid|familiar|knowledge|proficien\w*|ability|bachelor|master|bs|ms|phd)\b/i.test(l));
