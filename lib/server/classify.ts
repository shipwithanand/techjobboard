// Rules that decide whether a posting is a tech role, and read level, work
// setting, pay, experience and on-call from it. All plain regexes so they are
// easy to tune: add a case to tests/classify.test.ts when you change one.
import type { Level, WorkSetting } from "../types";

// Roles we never list, even when the title says "engineer".
const NOT_TECH =
  /\b(sales engineer|pre-?sales|solutions? (engineer|architect|consultant)|customer (engineer|success)|support engineer|technical support|field (engineer|application)|implementation (engineer|consultant|specialist|manager)|partner engineer|forward deployed (sales|account)|mechanical|civil|structural|chemical|manufacturing|process engineer|facilities|electrical engineer|hvac|construction|recruit\w*|sourcer|technical writer|designer|product manager|program manager|project manager|account (executive|manager|director))\b/i;

// Roles we skip unless the title is clearly engineering ("Software Engineer, Sales Tools" stays).
const NOT_TECH_UNLESS_ENG =
  /\b(sales|business development|talent|marketing|support|legal|counsel|attorney|paralegal|finance|accountant|accounting|payroll|people|hr|human resources|nurse|clinical|physician|content|copywriter|operations|office|assistant|analyst|strategist|consultant)\b/i;
const ENG_WORD = /software|developer|engineer\b|scientist|\bsre\b|devops|programmer|architect|\bsdet\b|technical staff/i;

// First match wins, so more specific families come first.
const FAMILY_RULES: [string, RegExp][] = [
  ["Eng management", /\b(engineering manager|manager,? (software )?engineering|(head|director|vp|vice president),? (of )?(software )?engineering|(director|head),? (platform|infrastructure|ml|data)|\bcto\b|chief technology officer|tech lead manager)\b/i],
  ["Security", /\b(security|appsec|application security|detection|threat|offensive|red team|penetration|pentest|cryptograph|infosec|vulnerability)\b/i],
  ["ML / AI", /\b(machine learning|ml|ai|artificial intelligence|deep learning|computer vision|nlp|natural language|llm|applied scientist|research (scientist|engineer)|mlops|perception|inference|model (training|evaluation)|evals?)\b/i],
  ["Data", /\b(data (engineer\w*|scien\w*|platform|infrastructure|architect|analyst)|analytics engineer|business intelligence|bi engineer|data warehouse|etl)\b/i],
  ["QA / Test", /\b(qa|quality assurance|quality engineer|test engineer|sdet|test automation|engineer in test|software (development )?engineer,? test)\b/i],
  ["Mobile", /\b(ios|android|mobile|react native|flutter|swift)\b/i],
  ["Embedded", /\b(embedded|firmware|fpga|asic|hardware engineer|silicon|kernel|robotics|autonomy|controls software|gpu|compiler|rtl|verification engineer)\b/i],
  ["Infra / SRE", /\b(site reliability|sre|devops|dev ops|infrastructure|platform engineer|cloud (engineer|architect)|production engineer|systems engineer|network engineer|release engineer|build engineer|developer productivity|devex|database (administrator|reliability|engineer)|dba|kubernetes|observability|storage engineer)\b/i],
  ["Frontend", /\b(front[- ]?end|ui engineer|web engineer|design engineer|javascript engineer|web developer)\b/i],
  ["Full-stack", /\bfull[- ]?stack\b/i],
  ["Backend", /\b(back[- ]?end|server[- ]side|api engineer|distributed systems|payments engineer)\b/i],
  ["Software", /\b(software|developer|programmer|swe|member of technical staff|mts|engineer|engineering|architect|coder)\b/i],
];

/** The role family for a tech job, or null if it isn't a tech role. */
export function classifyFamily(title: string, department?: string | null): string | null {
  const t = title.replace(/[()[\]]/g, " ");
  if (NOT_TECH.test(t)) return null;
  if (NOT_TECH_UNLESS_ENG.test(t) && !ENG_WORD.test(t)) {
    // Data analysts are the one analyst role we keep.
    if (!/\bdata analyst\b/i.test(t)) return null;
  }
  for (const [family, re] of FAMILY_RULES) if (re.test(t)) {
    // "AI" or "Security" alone in a non-engineering title (e.g. "AI Product Lead") isn't enough.
    if (family !== "Software" && family !== "Eng management" && !/engineer|developer|scien|architect|sre|devops|programmer|researcher|technical staff|swe|sdet|dba|analyst|qa|tester/i.test(t)) continue;
    return family;
  }
  // Generic titles in an engineering department, e.g. "Tech Lead, Payments".
  if (department && /engineering|r&d|research and development|technology/i.test(department) && /\b(lead|staff|principal|tech)\b/i.test(t)) return "Software";
  return null;
}

export function classifyLevel(title: string, yoeMin: number | null): Level {
  const t = title;
  if (/\b(intern|internship|co-?op|apprentice)\b/i.test(t)) return "Intern";
  if (/\b(staff|principal|distinguished|fellow|head of|director|vp|vice president|chief|architect)\b/i.test(t)) return "Staff+";
  if (/\b(senior|sr\.?|lead|iii|iv|level 3|l5)\b/i.test(t)) return "Senior";
  if (/\b(new grad|graduate|university|entry[- ]level|junior|jr\.?|early career|associate)\b|\b(engineer|developer) i\b|\b(engineer|developer),? 1\b/i.test(t)) return "New grad";
  if (yoeMin != null) {
    if (yoeMin >= 8) return "Staff+";
    if (yoeMin >= 5) return "Senior";
    if (yoeMin <= 1) return "New grad";
  }
  return "Mid";
}

/** Years of experience asked for, e.g. "5+ yrs" or "3–5 yrs". */
export function readYoe(text: string): { label: string; min: number | null } {
  const re = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?)?\s*(?:years?|yrs?)(?:['’]s?)?\s*(?:of\s+)?(?:[a-z/-]+\s+){0,4}?(?:experience|exp\b|in\b|building|working|developing|writing|professional|industry|software|engineering)/i;
  const m = text.match(re);
  if (!m) return { label: "", min: null };
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : null;
  if (a > 25 || (b != null && b > 30)) return { label: "", min: null };
  return { label: b && b > a ? `${a}–${b} yrs` : `${a}+ yrs`, min: a };
}

export function classifySetting(direct: WorkSetting | null, locations: string[], text: string): WorkSetting {
  if (direct) return direct;
  const loc = locations.join(" | ");
  if (/\bhybrid\b/i.test(loc)) return "Hybrid";
  if (/\bremote\b|anywhere|distributed/i.test(loc)) return "Remote";
  if (/\bhybrid\b/i.test(text) && /\b(days?|week|office)\b/i.test(text)) return "Hybrid";
  if (/\b(fully remote|100% remote|remote[- ]first|this (role|position) is remote|work from anywhere)\b/i.test(text)) return "Remote";
  return "Onsite";
}

const MONEY = String.raw`\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{2,3}(?:\.\d+)?\s?[kK]|\d{4,7}(?:\.\d+)?)`;
const RANGE = new RegExp(`${MONEY}\\s*(?:USD\\s*)?(?:-|–|—|to|and)\\s*${MONEY}`, "g");

const toK = (s: string) => {
  const v = parseFloat(s.replace(/[,\s$]/g, "").replace(/k$/i, ""));
  return /k$/i.test(s.trim()) ? v : v / 1000;
};

/** Yearly USD pay band in thousands, read from the description text. */
export function readPay(text: string): [number, number] | null {
  let lo = Infinity;
  let hi = 0;
  for (const m of text.matchAll(RANGE)) {
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 30);
    const before = text.slice(Math.max(0, m.index! - 12), m.index!);
    // Skip other currencies and hourly / monthly figures.
    if (/\b(CAD|AUD|SGD|NZD|HKD|MXN)\b|C\$|A\$/i.test(after + before)) continue;
    if (/\/\s*(hr|hour|month|mo)\b|per (hour|month)|hourly|monthly/i.test(after)) continue;
    const a = toK(m[1]);
    const b = toK(m[2]);
    if (!(a >= 20 && b >= a && b <= 2000)) continue;
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  }
  return hi ? [Math.round(lo), Math.round(hi)] : null;
}

export function readOnCall(text: string): boolean {
  return /\bon[- ]?call\b|pager ?duty rotation|pager rotation/i.test(text) && !/\b(no|without|never) on[- ]?call\b/i.test(text);
}
