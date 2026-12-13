import { STACK } from "./constants";
import { isStateCode, stateName } from "./us-states";
import type { EmploymentType, Filters, Job, Level, WorkSetting, YoeBucket } from "./types";

export const emptyFilters = (): Filters => ({
  q: "",
  families: [],
  level: "",
  setting: "",
  stages: [],
  include: [],
  exclude: [],
  minPay: 0,
  /** 0 = any time. */
  postedWithinHours: 0,
  visa: "",
  types: [],
  noClearance: false,
  yoe: [],
  yoeStated: false,
  companies: [],
  state: "",
  minMatch: 0,
});

/** A company slug as words, for when we don't have its name: "scale-ai" -> "Scale Ai". */
export const slugLabel = (slug: string) => slug.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
export const COMPANY_SLUG = /^[a-z0-9-]{1,80}$/;

export const EMPLOYMENT_TYPES: [EmploymentType, string][] = [
  ["full_time", "Full-time"],
  ["contract", "Contract"],
  ["internship", "Internship"],
  ["part_time", "Part-time"],
];
/**
 * Experience filter. A job goes in a group by the minimum years it asks for, so
 * "3–5 yrs" is in 2–4 and "5+ yrs" is in 5–7. Keep in step with the SQL in lib/server/jobs.ts.
 */
export const YOE_BUCKETS: { id: YoeBucket; label: string; tag: string; min: number; max: number }[] = [
  { id: "0-1", label: "0–1 yrs (new grad)", tag: "0–1 yrs", min: 0, max: 1 },
  { id: "2-4", label: "2–4 yrs", tag: "2–4 yrs", min: 2, max: 4 },
  { id: "5-7", label: "5–7 yrs", tag: "5–7 yrs", min: 5, max: 7 },
  { id: "8+", label: "8+ yrs", tag: "8+ yrs", min: 8, max: 99 },
];
export const isYoeBucket = (v: unknown): v is YoeBucket => YOE_BUCKETS.some((b) => b.id === v);
export const yoeTag = (b: YoeBucket) => YOE_BUCKETS.find((x) => x.id === b)?.tag ?? b;

/**
 * For a job that doesn't say how many years: the groups its title still fits.
 * "Mid" means the title gave no hint, so it fits any group.
 */
export const LEVEL_YOE: Record<Level, YoeBucket[] | "any"> = {
  Intern: ["0-1"],
  "New grad": ["0-1"],
  Mid: "any",
  Senior: ["5-7", "8+"],
  "Staff+": ["8+"],
};
/** Levels whose unstated-years jobs fit at least one of these groups. */
export const levelsForYoe = (buckets: YoeBucket[]) =>
  (Object.keys(LEVEL_YOE) as Level[]).filter((l) => LEVEL_YOE[l] === "any" || (LEVEL_YOE[l] as YoeBucket[]).some((b) => buckets.includes(b)));

/** Minimum years from a label like "3–5 yrs"; null when the posting doesn't say. */
export const yoeMin = (label: string): number | null => {
  const m = /^(\d+)/.exec(label ?? "");
  return m ? Number(m[1]) : null;
};

export function fitsYoe(job: Pick<Job, "yoe" | "level">, buckets: YoeBucket[], statedOnly = false): boolean {
  if (!buckets.length) return true;
  const min = yoeMin(job.yoe);
  if (min == null) return !statedOnly && levelsForYoe(buckets).includes(job.level);
  return YOE_BUCKETS.some((b) => buckets.includes(b.id) && min >= b.min && min <= b.max);
}

/** "Posted within" as words, e.g. 720 -> "Last 30 days". */
export const postedLabel = (h: number) =>
  !h ? "" : h === 24 ? "Posted today" : h === 168 ? "This week" : h % 24 === 0 ? `Last ${h / 24} days` : `Last ${h} hours`;
export const typeLabel = (t: EmploymentType) => EMPLOYMENT_TYPES.find(([k]) => k === t)?.[1] ?? "Temporary";

/**
 * In-memory version of the jobs query, used for the sample data when there is no
 * database. Keep it in step with the SQL in lib/server/jobs.ts. Match % (minMatch)
 * is applied in the browser, not here.
 */
export function matches(job: Job, f: Filters, hiddenCompanies: string[] = []): boolean {
  const co = job.company;
  const skills = [...job.mustHave, ...job.niceToHave];
  if (hiddenCompanies.includes(job.companyId)) return false;
  if (f.companies?.length && !f.companies.includes(job.companyId)) return false;
  if (f.families.length && !f.families.includes(job.family)) return false;
  if (f.level && f.level !== job.level) return false;
  if (f.setting && f.setting !== job.setting) return false;
  if (f.stages.length && !(co.stage && f.stages.includes(co.stage))) return false;
  if (f.include.length && !f.include.every((s) => skills.includes(s))) return false;
  if (f.exclude.some((s) => skills.includes(s))) return false;
  if (f.minPay && (!job.pay || job.pay[1] < f.minPay)) return false;
  if (f.postedWithinHours && job.postedHoursAgo > f.postedWithinHours) return false;
  if (f.visa === "yes" && job.visa !== "yes") return false;
  if (f.visa === "open" && job.visa === "no") return false;
  if (f.types.length && !f.types.includes(job.employmentType ?? "full_time")) return false;
  if (f.noClearance && job.clearance) return false;
  if (!fitsYoe(job, f.yoe ?? [], f.yoeStated)) return false;
  if (f.q) {
    const { phrases, words } = splitQuery(f.q);
    if (!phrases.every((p) => titleHasPhrase(job.title, p))) return false;
    const hay = `${job.title} ${co.name} ${job.family} ${job.summary.join(" ")}`.toLowerCase();
    if (!words.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}

export interface ParsedQuery {
  families: string[];
  include: string[];
  level: Level | "";
  setting: WorkSetting | "";
  minPay: number;
  /** Words that didn't turn into a filter, e.g. a company name. Searched as text. */
  rest: string;
}

const FAMILY_WORDS: Record<string, string> = {
  backend: "Backend", frontend: "Frontend", fullstack: "Full-stack", "full-stack": "Full-stack",
  mobile: "Mobile", ios: "Mobile", android: "Mobile", ml: "ML / AI", ai: "ML / AI", data: "Data",
  sre: "Infra / SRE", infra: "Infra / SRE", devops: "Infra / SRE", platform: "Infra / SRE", security: "Security", embedded: "Embedded",
  firmware: "Embedded", qa: "QA / Test", sdet: "QA / Test", manager: "Eng management", software: "Software",
};
const LEVEL_WORDS: Record<string, Level> = { intern: "Intern", internship: "Intern", "new grad": "New grad", junior: "New grad", mid: "Mid", senior: "Senior", staff: "Staff+" };
const ALIASES: Record<string, string> = { golang: "go", k8s: "kubernetes", ts: "typescript", js: "node.js" };

const QUOTED = /["“”]([^"“”]+)["“”]/g;

/** Splits search text into "quoted phrases" (exact title match) and loose words. */
export function splitQuery(q: string): { phrases: string[]; words: string } {
  const phrases: string[] = [];
  const words = q.replace(QUOTED, (_, p: string) => {
    const t = p.trim().replace(/\s+/g, " ");
    if (t) phrases.push(t);
    return " ";
  });
  return { phrases, words: words.replace(/["“”]/g, " ").replace(/\s+/g, " ").trim() };
}

/**
 * Title phrases that also match common ways of writing the same job. Typing software engineer
 * (with or without quotes) finds "Software Developer" and "SDE II" too; "engineer" and "developer"
 * are one role, so "Java developer" still finds "Java Software Engineer".
 * Each entry is a regex body (lowercase, spaces mean any whitespace) and the label for the search line.
 */
const ROLE_WORDS = "engineers?|developers?|programmers?|swe|sde|sdet";
export const TITLE_SYNONYMS: Record<string, { re: string; label: string }> = {
  "software engineer": {
    re: "software (development )?(engineers?|developers?)|software engineering (intern|internship|co-?op)s?|swe|sde",
    label: "Software engineer titles",
  },
  engineer: { re: ROLE_WORDS, label: "Engineer or developer titles" },
  developer: { re: ROLE_WORDS, label: "Engineer or developer titles" },
};

/** Puts title phrases and loose words back into one search string. */
export const joinQuery = (phrases: string[], words: string) => [...phrases.map((p) => `"${p}"`), words].filter(Boolean).join(" ");

/** Regex for a phrase as whole words, for JS and Postgres (~*): "java" doesn't match "JavaScript". */
export function titlePhraseRegex(phrase: string): string {
  const key = phrase.toLowerCase().trim().replace(/\s+/g, " ");
  const syn = TITLE_SYNONYMS[key];
  const body = syn
    ? `(${syn.re.replace(/ /g, "\\s+")})`
    : key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  return `(^|[^a-z0-9])${body}($|[^a-z0-9])`;
}

/** What a title phrase means, for the "We read ... as" line. */
export const phraseLabel = (phrase: string) => TITLE_SYNONYMS[phrase.toLowerCase().trim().replace(/\s+/g, " ")]?.label ?? `"${phrase}"`;

export const titleHasPhrase = (title: string, phrase: string) => new RegExp(titlePhraseRegex(phrase)).test(title.toLowerCase());

/** Turns a free-text query like "senior go backend remote 150k" into filters.
 *  Text in quotes ("backend engineer") is kept as-is and matched against job titles only. */
export function parseQuery(q: string): ParsedQuery {
  const { phrases, words } = splitQuery(q);
  let s = " " + words.toLowerCase().replace(/[,]/g, " ").replace(/\s+/g, " ") + " ";
  // Job titles. "software engineer" is a title, not the broad Software group (which holds every
  // "... Engineer" the classifier couldn't place, like "DSP Engineer"). With another group word
  // ("backend software engineer") the group says it better, so software is just a filler word there.
  const groupWord = Object.keys(FAMILY_WORDS).some((k) => k !== "software" && s.includes(" " + k + " "));
  const SWE = / (software (development )?(engineers?|developers?|engineering)|swe|sde) /;
  if (!groupWord && SWE.test(s)) {
    s = s.replace(SWE, " ");
    if (!phrases.some((p) => p.toLowerCase() === "software engineer")) phrases.push("software engineer");
  } else if (groupWord) {
    s = s.replace(/ software (development )?(?=engineer|developer)/, " ");
  }
  // "engineer" or "developer" typed loose means the title should be one: "data engineer" skips
  // Data Analyst and Data Scientist, "Java developer" skips a Java-using Product Manager.
  if (/ (engineers?|developers?|programmers?) /.test(s) && !phrases.some((p) => TITLE_SYNONYMS[p.toLowerCase()])) phrases.push("engineer");
  const quoted = phrases.map((p) => `"${p}"`).join(" ");
  const has = (w: string) => s.includes(" " + w + " ");
  const r: ParsedQuery = { families: [], include: [], level: "", setting: "", minPay: 0, rest: "" };
  const used: string[] = [];
  const use = (w: string) => (used.push(w), true);
  for (const [k, v] of Object.entries(FAMILY_WORDS)) if (has(k) && use(k) && !r.families.includes(v)) r.families.push(v);
  for (const [k, v] of Object.entries(LEVEL_WORDS)) if (has(k) && use(k)) r.level = v;
  for (const k of ["remote", "hybrid", "onsite"] as const) if (has(k) && use(k)) r.setting = (k[0].toUpperCase() + k.slice(1)) as WorkSetting;
  for (const skill of STACK) {
    const w = skill.toLowerCase();
    const alias = Object.entries(ALIASES).find(([a, target]) => target === w && has(a))?.[0];
    if (has(w)) use(w);
    if (alias) use(alias);
    if (has(w) || alias) r.include.push(skill);
  }
  const m = s.match(/\$?(\d{2,3})k/);
  if (m) {
    r.minPay = Number(m[1]);
    used.push(m[0].trim());
  }
  let rest = s;
  // Longest phrases first so "new grad" goes before "grad".
  for (const w of used.sort((a, b) => b.length - a.length)) rest = rest.split(" " + w + " ").join("  ");
  r.rest = rest
    .split(/\s+/)
    .filter((w) => w && !["and", "or", "jobs", "job", "roles", "role", "engineer", "engineers", "engineering", "developer", "developers", "programmer", "programmers", "in", "at", "/", "+"].includes(w))
    .join(" ");
  if (quoted) r.rest = (quoted + " " + r.rest).trim();
  return r;
}

export function describeFilters(f: Filters): string {
  return (
    [...(f.companies ?? []).map(slugLabel), f.q ? (/["“”]/.test(f.q) ? f.q : `"${f.q}"`) : "", f.level, ...f.families, ...f.include, ...f.exclude.map((x) => "no " + x), isStateCode(f.state) ? (f.setting === "Remote" ? `In ${stateName(f.state)} or remote` : `In ${stateName(f.state)}`) : "", isStateCode(f.state) && f.setting === "Remote" ? "" : f.setting, ...f.stages, f.minPay ? `$${f.minPay}k+` : "", postedLabel(f.postedWithinHours),
      f.visa === "yes" ? "Sponsors visas" : f.visa === "open" ? "Visa not ruled out" : "", ...f.types.map(typeLabel), f.noClearance ? "No clearance" : "",
      (f.yoe ?? []).length ? (f.yoe ?? []).map(yoeTag).join(" or ") + (f.yoeStated ? " (stated)" : "") : "", f.minMatch ? `${f.minMatch}%+ match` : ""]
      .filter(Boolean)
      .join(" · ") || "All tech jobs"
  );
}

export const ago = (h: number) => (h < 1 ? "just now" : h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`);
export const checkedAgo = (m: number) => (m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
export const payRange = (p: [number, number] | null) => (!p ? "Pay not listed" : p[0] === p[1] ? `$${p[0]}k` : `$${p[0]}k–$${p[1]}k`);
