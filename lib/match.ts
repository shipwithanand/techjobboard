// Job match scoring.
//
// Today this runs in the browser with simple rules over skills, level,
// location and pay. The `Matcher` interface is the seam for the planned
// Python + pgvector matcher: that service can return the same MatchResult
// (e.g. from POST /api/match { profileId, jobIds }) mixing embedding
// similarity into `score`, and the UI will not need to change.
import type { FitStatus, Job, Level, MatchPart, MatchResult, Profile } from "./types";

export interface Matcher {
  score(job: Job, profile: Profile): MatchResult;
}

const LEVEL_ORDER: Level[] = ["Intern", "New grad", "Mid", "Senior", "Staff+"];

// Weights add up to 100.
const W = { skills: 50, nice: 10, level: 20, location: 10, pay: 10 };

const status = (points: number, max: number): FitStatus => (points >= max * 0.8 ? "good" : points >= max * 0.4 ? "partial" : "miss");
const lc = (a: string[]) => new Set(a.map((s) => s.toLowerCase()));

export const ruleMatcher: Matcher = {
  score(job, p) {
    const have = lc(p.skills);
    const matchedSkills = job.mustHave.filter((s) => have.has(s.toLowerCase()));
    const missingSkills = job.mustHave.filter((s) => !have.has(s.toLowerCase()));
    const matchedNice = job.niceToHave.filter((s) => have.has(s.toLowerCase()));

    const skillPts = job.mustHave.length ? (W.skills * matchedSkills.length) / job.mustHave.length : W.skills;
    const nicePts = job.niceToHave.length ? (W.nice * matchedNice.length) / job.niceToHave.length : W.nice;

    const gap = LEVEL_ORDER.indexOf(job.level) - LEVEL_ORDER.indexOf(p.level);
    const levelPts = gap === 0 ? W.level : Math.abs(gap) === 1 ? W.level * 0.5 : 0;
    const levelDetail =
      gap === 0 ? `You're ${p.level}, it's ${job.level}` : gap > 0 ? `It's ${job.level}, a step up from ${p.level}` : `It's ${job.level}, below your ${p.level} level`;

    let locPts = W.location;
    let locDetail = job.setting === "Remote" ? `Remote (${job.location})` : `${job.setting} in ${job.location}`;
    if (p.setting === "Remote" && job.setting !== "Remote") {
      locPts = job.setting === "Hybrid" ? W.location * 0.4 : 0;
      locDetail += ", you prefer remote";
    } else if (p.setting && p.setting === job.setting) locDetail += ", as you prefer";

    let payPts = W.pay;
    let payDetail = job.pay ? `$${job.pay[0]}k–$${job.pay[1]}k` : "Pay not listed";
    if (!job.pay) {
      payPts = W.pay * 0.5;
    } else if (p.minPay) {
      if (job.pay[1] < p.minPay) {
        payPts = 0;
        payDetail += `, under your $${p.minPay}k minimum`;
      } else if (job.pay[0] < p.minPay) {
        payPts = W.pay * 0.6;
        payDetail += `, your $${p.minPay}k is inside the band`;
      } else payDetail += `, above your $${p.minPay}k minimum`;
    }

    const parts: MatchPart[] = [
      { key: "skills", label: "Must-have skills", points: skillPts, max: W.skills, status: status(skillPts, W.skills), detail: `${matchedSkills.length} of ${job.mustHave.length} on your resume` },
      { key: "nice", label: "Nice-to-have skills", points: nicePts, max: W.nice, status: status(nicePts, W.nice), detail: job.niceToHave.length ? `${matchedNice.length} of ${job.niceToHave.length}` : "None listed" },
      { key: "level", label: "Level", points: levelPts, max: W.level, status: status(levelPts, W.level), detail: levelDetail },
      { key: "location", label: "Where", points: locPts, max: W.location, status: status(locPts, W.location), detail: locDetail },
      { key: "pay", label: "Pay", points: payPts, max: W.pay, status: status(payPts, W.pay), detail: payDetail },
    ];
    const score = Math.round(parts.reduce((s, x) => s + x.points, 0));
    return { score, parts, matchedSkills, missingSkills, matchedNice };
  },
};

export const matchTone = (score: number) => (score >= 75 ? "great" : score >= 50 ? "ok" : "low");
export const matchWord = (score: number) => (score >= 75 ? "Great match" : score >= 50 ? "Fair match" : "Long shot");
