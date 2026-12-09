import { COMPANIES, STACK } from "./data";
import { ruleMatcher } from "./match";
import type { Filters, Job, Level, Profile, WorkSetting } from "./types";

export const emptyFilters = (): Filters => ({
  families: [],
  level: "",
  setting: "",
  stages: [],
  include: [],
  exclude: [],
  minPay: 0,
  postedWithinHours: 168,
  noOnCall: false,
  minMatch: 0,
});

export function matches(job: Job, f: Filters, hiddenCompanies: string[] = [], profile: Profile | null = null): boolean {
  const co = COMPANIES[job.companyId];
  const skills = [...job.mustHave, ...job.niceToHave];
  if (hiddenCompanies.includes(job.companyId)) return false;
  if (f.families.length && !f.families.includes(job.family)) return false;
  if (f.level && f.level !== job.level) return false;
  if (f.setting && f.setting !== job.setting) return false;
  if (f.stages.length && !f.stages.includes(co.stage)) return false;
  if (f.include.length && !f.include.every((s) => skills.includes(s))) return false;
  if (f.exclude.some((s) => skills.includes(s))) return false;
  if (f.minPay && job.pay[1] < f.minPay) return false;
  if (job.postedHoursAgo > f.postedWithinHours) return false;
  if (f.noOnCall && job.onCall) return false;
  if (f.minMatch && profile && ruleMatcher.score(job, profile).score < f.minMatch) return false;
  return true;
}

export interface ParsedQuery {
  families: string[];
  include: string[];
  level: Level | "";
  setting: WorkSetting | "";
  minPay: number;
}

const FAMILY_WORDS: Record<string, string> = {
  backend: "Backend", frontend: "Frontend", fullstack: "Full-stack", "full-stack": "Full-stack",
  mobile: "Mobile", ios: "Mobile", android: "Mobile", ml: "ML / AI", ai: "ML / AI", data: "Data",
  sre: "Infra / SRE", infra: "Infra / SRE", devops: "Infra / SRE", security: "Security", embedded: "Embedded",
};
const LEVEL_WORDS: Record<string, Level> = { "new grad": "New grad", junior: "New grad", mid: "Mid", senior: "Senior", staff: "Staff+" };
const ALIASES: Record<string, string> = { golang: "go", k8s: "kubernetes", ts: "typescript", js: "node.js" };

/** Turns a free-text query like "senior go backend remote 150k" into filters. */
export function parseQuery(q: string): ParsedQuery {
  const s = " " + q.toLowerCase().replace(/[,]/g, " ") + " ";
  const has = (w: string) => s.includes(" " + w + " ");
  const r: ParsedQuery = { families: [], include: [], level: "", setting: "", minPay: 0 };
  for (const [k, v] of Object.entries(FAMILY_WORDS)) if (has(k) && !r.families.includes(v)) r.families.push(v);
  for (const [k, v] of Object.entries(LEVEL_WORDS)) if (has(k)) r.level = v;
  for (const k of ["remote", "hybrid", "onsite"] as const) if (has(k)) r.setting = (k[0].toUpperCase() + k.slice(1)) as WorkSetting;
  for (const skill of STACK) {
    const w = skill.toLowerCase();
    const aliased = Object.entries(ALIASES).some(([a, target]) => target === w && has(a));
    if (has(w) || aliased) r.include.push(skill);
  }
  const m = s.match(/\$?(\d{2,3})k/);
  if (m) r.minPay = Number(m[1]);
  return r;
}

export function describeFilters(f: Filters): string {
  return (
    [f.level, ...f.families, ...f.include, ...f.exclude.map((x) => "no " + x), f.setting, ...f.stages, f.minPay ? `$${f.minPay}k+` : "", f.minMatch ? `${f.minMatch}%+ match` : ""]
      .filter(Boolean)
      .join(" · ") || "All tech jobs"
  );
}

export const ago = (h: number) => (h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`);
export const checkedAgo = (m: number) => (m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`);
export const payRange = (p: [number, number]) => `$${p[0]}k–$${p[1]}k`;
