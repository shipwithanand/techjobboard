import { STACK } from "./constants";
import type { EmploymentType, Filters, Job, Level, WorkSetting } from "./types";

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
  minMatch: 0,
});

export const EMPLOYMENT_TYPES: [EmploymentType, string][] = [
  ["full_time", "Full-time"],
  ["contract", "Contract"],
  ["internship", "Internship"],
  ["part_time", "Part-time"],
];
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
  if (f.q) {
    const hay = `${job.title} ${co.name} ${job.family} ${job.summary.join(" ")}`.toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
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

/** Turns a free-text query like "senior go backend remote 150k" into filters. */
export function parseQuery(q: string): ParsedQuery {
  const s = " " + q.toLowerCase().replace(/[,]/g, " ") + " ";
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
    .filter((w) => w && !["and", "or", "jobs", "job", "roles", "role", "engineer", "engineering", "developer", "in", "at", "/", "+"].includes(w))
    .join(" ");
  return r;
}

export function describeFilters(f: Filters): string {
  return (
    [f.q ? `"${f.q}"` : "", f.level, ...f.families, ...f.include, ...f.exclude.map((x) => "no " + x), f.setting, ...f.stages, f.minPay ? `$${f.minPay}k+` : "", postedLabel(f.postedWithinHours),
      f.visa === "yes" ? "Sponsors visas" : f.visa === "open" ? "Visa not ruled out" : "", ...f.types.map(typeLabel), f.noClearance ? "No clearance" : "", f.minMatch ? `${f.minMatch}%+ match` : ""]
      .filter(Boolean)
      .join(" · ") || "All tech jobs"
  );
}

export const ago = (h: number) => (h < 1 ? "just now" : h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`);
export const checkedAgo = (m: number) => (m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
export const payRange = (p: [number, number] | null) => (!p ? "Pay not listed" : p[0] === p[1] ? `$${p[0]}k` : `$${p[0]}k–$${p[1]}k`);
