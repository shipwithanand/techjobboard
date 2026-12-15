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
export type MatchJob = Pick<Job, "family" | "level" | "yoe" | "setting" | "location" | "states" | "pay" | "mustHave" | "niceToHave" | "visa" | "clearance" | "employmentType"> & {
  /** The posting's title, for "Job titles you want". */
  title?: string;
};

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

/* ---------- job titles ---------- */

// Phrases that mean one thing, written as one word so "Full Stack" and "full-stack" compare equal.
const TITLE_PHRASES: [RegExp, string][] = [
  [/\bfull[\s-]?stack\b/g, "fullstack"],
  [/\bfront[\s-]?end\b/g, "frontend"],
  [/\bback[\s-]?end\b/g, "backend"],
  [/\bdev[\s-]?ops\b/g, "devops"],
  [/\bmachine learning\b/g, "ml"],
  [/\bartificial intelligence\b/g, "ai"],
  [/\bsite reliability\b/g, "sre"],
  [/\bquality assurance\b/g, "qa"],
  [/\bdata base\b/g, "database"],
  [/\bsoftware development engineer in test\b|\bsdet\b/g, "qa engineer"],
  [/\bsoftware development engineer\b|\bsde\b|\bswe\b/g, "software engineer"],
  [/\bc\+\+/g, "cpp"],
  [/\bc#/g, "csharp"],
  [/\.net\b/g, "dotnet"],
  [/\bnode\.?js\b/g, "node"],
  [/\breact\.?js\b/g, "react"],
  [/\bgolang\b/g, "go"],
];
// Same word, different spelling. Engineer, developer and programmer count as one job here.
const TITLE_WORDS: Record<string, string> = {
  developer: "engineer", dev: "engineer", programmer: "engineer", eng: "engineer", engr: "engineer", engineers: "engineer",
  mgr: "manager", ml: "ml", ai: "ml", "ml/ai": "ml", "ai/ml": "ml", reliability: "sre", ios: "ios", android: "android",
  scientists: "scientist", analysts: "analyst", architects: "architect",
};
// Level and filler words: level has its own points, so "Senior Java Developer" still matches a plain "Java Developer" job.
const TITLE_SKIP = new Set([
  "senior", "sr", "junior", "jr", "staff", "principal", "lead", "mid", "level", "entry", "associate", "intern", "internship", "new", "grad", "graduate",
  "i", "ii", "iii", "iv", "v", "1", "2", "3", "4", "5", "the", "and", "of", "for", "in", "at", "with", "a", "an", "to", "remote", "hybrid", "onsite", "us", "usa",
  "contract", "fulltime", "full", "time", "part", "role", "position", "team",
]);

/** The words of a job title that say what the job is: "Sr. Full-Stack Developer (React)" -> fullstack, engineer, react. */
export function titleWords(raw: string): string[] {
  let s = ` ${raw.toLowerCase()} `;
  for (const [re, to] of TITLE_PHRASES) s = s.replace(re, ` ${to} `);
  const out = s
    .split(/[^a-z0-9+#/]+/)
    .flatMap((w) => (w.includes("/") && !TITLE_WORDS[w] ? w.split("/") : [w]))
    .map((w) => TITLE_WORDS[w] ?? w)
    .filter((w) => w && !TITLE_SKIP.has(w));
  return [...new Set(out)];
}

/** Words common to most tech titles: on their own they don't make a match. */
const GENERIC = new Set(["engineer", "software", "engineering"]);

/**
 * How well a job's title matches one the person wants: 1 = every word of theirs is in it
 * ("Java Developer" vs "Senior Software Engineer, Java"), 0.5 = the specific words are but the
 * kind of job differs, or most of them are; 0 = not really.
 */
export function titleMatch(jobTitle: string, wanted: string): number {
  const want = titleWords(wanted);
  if (!want.length) return 0;
  const job = new Set(titleWords(jobTitle));
  const hit = want.filter((w) => job.has(w));
  if (hit.length === want.length) return 1;
  const specific = want.filter((w) => !GENERIC.has(w));
  const specificHit = specific.filter((w) => job.has(w));
  if (!specific.length) return 0; // "Software Engineer" wanted, but the job is something else
  if (specificHit.length === specific.length) return 0.5;
  return specific.length >= 3 && specificHit.length >= specific.length - 1 && want.some((w) => GENERIC.has(w) && job.has(w)) ? 0.5 : 0;
}

/** The best of the person's wanted titles for this job, or null when they gave none. */
export function bestTitle(jobTitle: string | undefined, wanted: string[] | undefined): { title: string; strength: number } | null {
  if (!wanted?.length || !jobTitle) return null;
  let best = { title: wanted[0], strength: 0 };
  for (const t of wanted) {
    const m = titleMatch(jobTitle, t);
    if (m > best.strength) best = { title: t, strength: m };
  }
  return best;
}

/* ---------- deal-breakers ---------- */

/**
 * The must-haves from onboarding that this job fails, worded for the breakdown. A job that fails
 * one is left out of their matches and its score is capped (see MUST_HAVE_CAP), so a job you said
 * you can't take never looks like a good match.
 */
export function mustHaveMisses(job: MatchJob, p: Profile): string[] {
  const out: string[] = [];
  if (p.setting === "Remote" && job.setting !== "Remote") out.push(`${job.setting === "Hybrid" ? "Hybrid" : "On-site"}, and you need remote`);
  if (p.needsVisa && job.visa === "no") out.push("Doesn't sponsor visas, and you need sponsorship");
  if (p.minPay && job.pay && job.pay[1] < p.minPay) out.push(`Pays up to $${job.pay[1]}k, under your $${p.minPay}k minimum`);
  if (p.noClearance && job.clearance) out.push("Needs a security clearance");
  if (p.noContract && (job.employmentType === "contract" || job.employmentType === "temporary")) out.push("Contract job");
  const avoid = avoidedSkills(job, p);
  if (avoid.length) out.push(`Needs ${avoid.join(", ")}, which you'd rather skip`);
  return out;
}

/** Why a job is left out of someone's matches entirely, or null. */
export function dealBreaker(job: MatchJob, p: Profile): string | null {
  return mustHaveMisses(job, p)[0] ?? null;
}

/** The most a job can score when it fails one of the person's must-haves. */
export const MUST_HAVE_CAP = 20;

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

  // Role: the kind of role (family), and the job titles they want when they gave any.
  let famFrac = 1;
  let roleDetail = `${job.family} role`;
  if (p.roles.length && !p.roles.includes(job.family)) {
    const near = p.roles.some((r) => NEAR[r]?.includes(job.family));
    famFrac = near ? 0.5 : 0;
    roleDetail = `${job.family} role; you asked for ${p.roles.join(" or ")}`;
  } else if (p.roles.length) roleDetail += ", as you asked";
  // A title they asked for is the strongest sign: it counts in full even outside their role
  // families. With titles given, a right-family job whose title doesn't match keeps 3/4.
  const title = bestTitle(job.title, p.titles);
  let roleFrac = famFrac;
  if (title) {
    roleFrac = Math.max(title.strength, famFrac * 0.75 + title.strength * 0.25);
    if (title.strength === 1) roleDetail = `Title matches "${title.title}"`;
    else if (title.strength > 0) roleDetail = `Title is close to "${title.title}"; ${roleDetail.charAt(0).toLowerCase()}${roleDetail.slice(1)}`;
  }
  const rolePts = WEIGHTS.role * roleFrac;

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
  const total = Math.round(parts.reduce((s, x) => s + x.points, 0));
  // A failed must-have caps the score and says so as its own line, so the parts and the
  // headline always add up ("79 points, capped at 20%: doesn't sponsor visas").
  const misses = mustHaveMisses(job, p);
  const cap = misses.length && total > MUST_HAVE_CAP ? { max: MUST_HAVE_CAP, reasons: misses } : undefined;
  const score = cap ? MUST_HAVE_CAP : total;
  return { score, total, cap, parts, matchedSkills, missingSkills, matchedNice, titleMatch: title?.strength ?? 0 };
}

/** One short line on why a job fits, from the score's parts: "5 of 6 skills · right level · remote". No AI call. */
export function whyLine(m: MatchResult): string {
  if (m.cap) return `Fails a must-have: ${m.cap.reasons[0].charAt(0).toLowerCase()}${m.cap.reasons[0].slice(1)}`;
  const part = (k: string) => m.parts.find((x) => x.key === k);
  const bits: string[] = [];
  const sk = part("skills");
  if (sk && sk.detail.startsWith("You have")) bits.push(`${m.matchedSkills.length} of ${m.matchedSkills.length + m.missingSkills.length} skills`);
  if (m.titleMatch === 1) bits.push("your title");
  else if (part("role")?.status === "good") bits.push("your role");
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
export const MAX_TITLES = 5;

const LEVELS: Level[] = LEVEL_ORDER;
const SETTINGS = ["Remote", "Hybrid", "Onsite"] as const;

const uniqueCi = (xs: string[]) => xs.filter((s, i) => xs.findIndex((o) => o.toLowerCase() === s.toLowerCase()) === i);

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
    titles: uniqueCi(strs(x.titles, 20, 80)).slice(0, MAX_TITLES),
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
