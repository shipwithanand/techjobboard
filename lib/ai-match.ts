// Job match scoring for AI matching (FEATURES.aiMatch).
//
// The AI reads each job once (skills, years) and each resume once (skills, years, roles); this
// file turns those into a 0-100 score with plain rules. It is pure, so the browser (match % on
// cards), the server (top matches, daily email) and the tests all use the same numbers, and
// scoring costs nothing per person.
import { yoeMin } from "./filters";
import { SKILL_ALIASES } from "./skills";
import { isStateCode } from "./us-states";
import type { FitStatus, Job, Level, MatchPart, MatchResult, Profile } from "./types";

/** The job fields scoring reads. */
export type MatchJob = Pick<Job, "family" | "level" | "yoe" | "setting" | "location" | "states" | "pay" | "mustHave" | "niceToHave" | "visa" | "clearance" | "employmentType">;

const LEVEL_ORDER: Level[] = ["Intern", "New grad", "Mid", "Senior", "Staff+"];

/** Weights add up to 100. */
export const WEIGHTS = { skills: 40, nice: 5, role: 20, level: 15, location: 10, pay: 10 } as const;

/** Roles close enough to count for half (or more) when they aren't the exact one asked for. */
const NEAR: Record<string, string[]> = {
  Software: ["Backend", "Frontend", "Full-stack", "Mobile", "Embedded"],
  Backend: ["Software", "Full-stack", "Infra / SRE", "Data"],
  Frontend: ["Software", "Full-stack", "Mobile"],
  "Full-stack": ["Software", "Backend", "Frontend"],
  Mobile: ["Software", "Frontend"],
  "ML / AI": ["Data", "Backend"],
  Data: ["ML / AI", "Backend"],
  "Infra / SRE": ["Backend", "Security"],
  Security: ["Infra / SRE"],
  Embedded: ["Software"],
  "QA / Test": ["Software"],
  "Eng management": [],
};

/** The asked-for roles plus the ones close to them: the families worth scoring at all. Empty = any. */
export function nearbyFamilies(roles: string[]): string[] {
  return [...new Set(roles.flatMap((r) => [r, ...(NEAR[r] ?? [])]))];
}

/* ---------- skill names ---------- */

const ALIAS = new Map<string, string>();
for (const [name, aliases] of Object.entries(SKILL_ALIASES)) {
  ALIAS.set(name.toLowerCase(), name.toLowerCase());
  for (const a of aliases) ALIAS.set(a.toLowerCase(), name.toLowerCase());
}
// Spellings the AI tends to use that the dictionary doesn't list.
for (const [a, b] of Object.entries({
  "node": "node.js", "react.js": "react", "vue.js": "vue", "next": "next.js", "k8s": "kubernetes", "golang": "go", "postgres sql": "postgres",
  "amazon web services": "aws", "google cloud platform": "gcp", "microsoft azure": "azure", "machine learning": "ml", "ci/cd": "ci/cd",
})) ALIAS.set(a, ALIAS.get(b) ?? b);

/** One spelling per skill, for comparing: "PostgreSQL" and "postgres" both become "postgres". */
export function skillKey(raw: string): string {
  let s = raw.toLowerCase().trim().replace(/\s+/g, " ");
  // "Amazon Web Services (AWS)" -> try "aws" too.
  const paren = /\(([^)]+)\)/.exec(s)?.[1]?.trim();
  if (paren && ALIAS.has(paren)) return ALIAS.get(paren)!;
  s = s.replace(/\s*\([^)]*\)/g, "").trim();
  if (ALIAS.has(s)) return ALIAS.get(s)!;
  const bare = s.replace(/\.js$|js$/, "").replace(/[^a-z0-9+#/ ]/g, "").trim();
  return ALIAS.get(bare) ?? bare;
}

/* ---------- deal-breakers ---------- */

/** Why a job is left out of someone's matches entirely, or null. */
export function dealBreaker(job: MatchJob, p: Profile): string | null {
  if (p.needsVisa && job.visa === "no") return "Says it can't sponsor visas";
  if (p.noClearance && job.clearance) return "Needs a security clearance";
  if (p.noContract && (job.employmentType === "contract" || job.employmentType === "temporary")) return "Contract job";
  const avoid = avoidedSkills(job, p);
  if (avoid.length) return `Needs ${avoid.join(", ")}, which you'd rather skip`;
  return null;
}

/** The job's must-have skills that the person said they'd rather not work with. */
export function avoidedSkills(job: Pick<MatchJob, "mustHave">, p: Pick<Profile, "avoidSkills">): string[] {
  if (!p.avoidSkills?.length) return [];
  const avoid = new Set(p.avoidSkills.map(skillKey));
  return job.mustHave.filter((s) => avoid.has(skillKey(s)));
}

/* ---------- score ---------- */

const status = (points: number, max: number): FitStatus => (points >= max * 0.8 ? "good" : points >= max * 0.4 ? "partial" : "miss");

/** How many "unknown" skills a short skill list is padded with, at half credit. */
const SKILL_PRIOR = 2;

export function scoreJob(job: MatchJob, p: Profile): MatchResult {
  const have = new Set(p.skills.map(skillKey));
  const matchedSkills = job.mustHave.filter((s) => have.has(skillKey(s)));
  const missingSkills = job.mustHave.filter((s) => !have.has(skillKey(s)));
  const matchedNice = job.niceToHave.filter((s) => have.has(skillKey(s)));

  // Skills, in two parts:
  // - coverage (80%): share of the job's must-haves you have, pulled toward half when the job lists only a few,
  //   so "2 of 2" counts for less than "6 of 6".
  // - core (20%): whether the job uses your main skills (resume order = most used first), not just side ones like Git.
  const n = job.mustHave.length;
  const coverage = n ? (matchedSkills.length + SKILL_PRIOR * 0.5) / (n + SKILL_PRIOR) : 0.5;
  const top = p.skills.slice(0, 12).map(skillKey);
  const coreRank = Math.min(...matchedSkills.map((s) => top.indexOf(skillKey(s))).filter((i) => i >= 0), 99);
  const core = !n ? 0.5 : coreRank < 6 ? 1 : coreRank < 12 ? 0.6 : 0;
  const skillPts = WEIGHTS.skills * (0.8 * coverage + 0.2 * core);
  const nicePts = job.niceToHave.length ? (WEIGHTS.nice * matchedNice.length) / job.niceToHave.length : WEIGHTS.nice * 0.6;

  // Role.
  let rolePts: number = WEIGHTS.role;
  let roleDetail = `${job.family} role`;
  if (p.roles.length && !p.roles.includes(job.family)) {
    const near = p.roles.some((r) => NEAR[r]?.includes(job.family));
    rolePts = near ? WEIGHTS.role * 0.5 : 0;
    roleDetail = `${job.family} role; you asked for ${p.roles.join(" or ")}`;
  } else if (p.roles.length) roleDetail += ", as you asked";

  // Level: the years the posting asks for when it says, else its level.
  const min = yoeMin(job.yoe);
  let levelPts: number;
  let levelDetail: string;
  if (min != null) {
    const short = min - p.years;
    levelPts = short <= 0 ? WEIGHTS.level : short <= 1 ? WEIGHTS.level * 0.6 : short <= 2 ? WEIGHTS.level * 0.25 : 0;
    // Far more experience than asked for usually means the role is too junior.
    if (short <= -6 && LEVEL_ORDER.indexOf(job.level) < LEVEL_ORDER.indexOf(p.level) - 1) levelPts = WEIGHTS.level * 0.4;
    levelDetail = `Asks for ${job.yoe}, you have ${p.years} yrs`;
  } else {
    const gap = LEVEL_ORDER.indexOf(job.level) - LEVEL_ORDER.indexOf(p.level);
    levelPts = gap === 0 ? WEIGHTS.level : Math.abs(gap) === 1 ? WEIGHTS.level * 0.5 : 0;
    levelDetail = gap === 0 ? `${job.level}, like you` : gap > 0 ? `${job.level}, a step up from ${p.level}` : `${job.level}, below your ${p.level} level`;
  }

  // Where.
  let locPts: number = WEIGHTS.location;
  let locDetail = job.setting === "Remote" ? `Remote (${job.location})` : `${job.setting} in ${job.location}`;
  if (p.setting === "Remote" && job.setting !== "Remote") {
    locPts = job.setting === "Hybrid" ? WEIGHTS.location * 0.4 : 0;
    locDetail += ", you want remote";
  } else if (p.setting === "Onsite" && job.setting === "Remote") {
    locPts = WEIGHTS.location * 0.7;
  } else if (p.setting && p.setting === job.setting) locDetail += ", as you want";
  // Their state: an on-site or hybrid job elsewhere counts only if they'd move.
  if (p.homeState && job.setting !== "Remote" && job.states?.length && locPts > 0) {
    if (job.states.includes(p.homeState)) locDetail += ", in your state";
    else if (!p.relocate) {
      locPts = Math.min(locPts, WEIGHTS.location * 0.2);
      locDetail += `, not in ${p.homeState}`;
    } else locDetail += ", you'd move";
  }

  // Pay.
  let payPts: number = WEIGHTS.pay;
  let payDetail = job.pay ? `$${job.pay[0]}k–$${job.pay[1]}k` : "Pay not listed";
  if (!job.pay) {
    payPts = WEIGHTS.pay * 0.5;
  } else if (p.minPay) {
    if (job.pay[1] < p.minPay) {
      payPts = 0;
      payDetail += `, under your $${p.minPay}k`;
    } else if (job.pay[0] < p.minPay) {
      payPts = WEIGHTS.pay * 0.6;
      payDetail += `, your $${p.minPay}k is inside the range`;
    } else payDetail += `, above your $${p.minPay}k`;
  }

  const parts: MatchPart[] = [
    { key: "skills", label: "Must-have skills", points: skillPts, max: WEIGHTS.skills, status: status(skillPts, WEIGHTS.skills), detail: job.mustHave.length ? `You have ${matchedSkills.length} of ${job.mustHave.length}` : "None listed" },
    { key: "role", label: "Role", points: rolePts, max: WEIGHTS.role, status: status(rolePts, WEIGHTS.role), detail: roleDetail },
    { key: "level", label: "Experience", points: levelPts, max: WEIGHTS.level, status: status(levelPts, WEIGHTS.level), detail: levelDetail },
    { key: "location", label: "Where", points: locPts, max: WEIGHTS.location, status: status(locPts, WEIGHTS.location), detail: locDetail },
    { key: "pay", label: "Pay", points: payPts, max: WEIGHTS.pay, status: status(payPts, WEIGHTS.pay), detail: payDetail },
    { key: "nice", label: "Nice-to-have skills", points: nicePts, max: WEIGHTS.nice, status: status(nicePts, WEIGHTS.nice), detail: job.niceToHave.length ? `You have ${matchedNice.length} of ${job.niceToHave.length}` : "None listed" },
  ];
  let score = Math.round(parts.reduce((s, x) => s + x.points, 0));
  if (dealBreaker(job, p)) score = Math.min(score, 20);
  return { score, parts, matchedSkills, missingSkills, matchedNice };
}

/** One short line on why a job fits, from the score's parts: "5 of 6 skills · right level · remote". No AI call. */
export function whyLine(m: MatchResult): string {
  const part = (k: string) => m.parts.find((x) => x.key === k);
  const bits: string[] = [];
  const sk = part("skills");
  if (sk && sk.detail.startsWith("You have")) bits.push(`${m.matchedSkills.length} of ${m.matchedSkills.length + m.missingSkills.length} skills`);
  if (part("role")?.status === "good") bits.push("your role");
  const lv = part("level");
  if (lv?.status === "good") bits.push("right level");
  else if (lv?.status === "miss") bits.push(/below/.test(lv.detail) ? "below your level" : "a stretch on level");
  const loc = part("location");
  if (loc?.status === "good") bits.push(/your state/.test(loc.detail) ? "in your state" : /^Remote/.test(loc.detail) ? "remote" : "where you want");
  else if (loc?.status === "miss") bits.push(/not in/.test(loc.detail) ? "outside your state" : "not remote");
  const pay = part("pay");
  if (pay?.status === "good" && !/not listed/.test(pay.detail)) bits.push("pay fits");
  else if (pay?.status === "miss") bits.push("pay below your minimum");
  return bits.slice(0, 4).join(" · ");
}

export const matchTone = (score: number) => (score >= 75 ? "great" : score >= 50 ? "ok" : "low");
export const matchWord = (score: number) => (score >= 75 ? "Great match" : score >= 50 ? "Fair match" : "Long shot");

/* ---------- profile input ---------- */

export const MAX_ROLES = 3;
export const MAX_SKILLS = 60;
export const MAX_AVOID = 30;

const LEVELS: Level[] = LEVEL_ORDER;
const SETTINGS = ["Remote", "Hybrid", "Onsite"] as const;

/** A profile from untrusted input (the browser), with every field checked and capped. */
export function cleanProfile(input: unknown, families: readonly string[]): Profile | null {
  if (!input || typeof input !== "object") return null;
  const x = input as Record<string, unknown>;
  const strs = (v: unknown, max: number, len = 60) =>
    Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter((s) => s && s.length <= len))].slice(0, max) : [];
  const level = LEVELS.includes(x.level as Level) ? (x.level as Level) : "Mid";
  const years = Math.max(0, Math.min(50, Math.round(Number(x.years) || 0)));
  return {
    resumeName: typeof x.resumeName === "string" ? x.resumeName.slice(0, 200) : "",
    roles: strs(x.roles, 50).filter((r) => families.includes(r)).slice(0, MAX_ROLES),
    level,
    years,
    skills: strs(x.skills, MAX_SKILLS),
    setting: SETTINGS.includes(x.setting as (typeof SETTINGS)[number]) ? (x.setting as Profile["setting"]) : "",
    minPay: Math.max(0, Math.min(1000, Math.round(Number(x.minPay) || 0))),
    needsVisa: x.needsVisa === true,
    noClearance: x.noClearance === true,
    noContract: x.noContract === true,
    dailyEmail: x.dailyEmail !== false,
    summary: typeof x.summary === "string" ? x.summary.slice(0, 800) : "",
    avoidSkills: strs(x.avoidSkills, MAX_AVOID),
    homeState: isStateCode(x.homeState) ? x.homeState : "",
    relocate: x.relocate === true,
  };
}
