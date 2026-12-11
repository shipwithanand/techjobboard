// Numbers for a company's page, worked out from its open jobs. Pure, so the sample
// data, the database and the tests all share it.
import { LEVELS } from "./constants";
import type { Job, Level, WorkSetting } from "./types";

export type CompanyJob = Job & { locations: string[] };

export interface LevelPay {
  level: Level;
  /** Middle of the posted lows and highs, in thousands of USD a year. */
  low: number;
  high: number;
  jobs: number;
}

export interface CompanyStats {
  open: number;
  /** Open jobs first posted in the last 7 and 30 days. */
  new7: number;
  new30: number;
  settings: Record<WorkSetting, number>;
  /** Cities and regions named on open jobs, most jobs first (remote not included). */
  places: { name: string; jobs: number }[];
  /** Levels with at least MIN_PAY_JOBS posted ranges. */
  pay: LevelPay[];
  payListed: number;
  visaYes: number;
  visaNo: number;
  families: { name: string; jobs: number }[];
}

export const MIN_PAY_JOBS = 2;
const MAX_PLACES = 8;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

const REMOTE = /^\s*(fully\s+)?remote\b|\bwork from home\b|^\s*(anywhere|worldwide|global|distributed)\s*$/i;
const COUNTRY_TAIL = /\s*(,|-|\()\s*(united states( of america)?|usa|u\.s\.a?\.?|us)\s*\)?\s*$/i;

/** "San Francisco, CA, United States" -> "San Francisco, CA". null for remote or empty. */
export function placeName(loc: string): string | null {
  const s = loc.replace(/\s+/g, " ").trim();
  if (!s || REMOTE.test(s)) return null;
  const out = s.replace(COUNTRY_TAIL, "").replace(/\s*,\s*$/, "").trim();
  if (!out || /^(united states( of america)?|usa|us|u\.s\.)$/i.test(out)) return "Anywhere in the US";
  return out;
}

export function companyStats(jobs: CompanyJob[]): CompanyStats {
  const settings: Record<WorkSetting, number> = { Remote: 0, Hybrid: 0, Onsite: 0 };
  const places = new Map<string, { name: string; jobs: number }>();
  const families = new Map<string, number>();
  let visaYes = 0;
  let visaNo = 0;
  for (const j of jobs) {
    settings[j.setting] = (settings[j.setting] ?? 0) + 1;
    if (j.visa === "yes") visaYes++;
    if (j.visa === "no") visaNo++;
    families.set(j.family, (families.get(j.family) ?? 0) + 1);
    const seen = new Set<string>();
    for (const loc of j.locations.length ? j.locations : [j.location]) {
      const name = placeName(loc);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const p = places.get(key) ?? { name, jobs: 0 };
      p.jobs++;
      places.set(key, p);
    }
  }

  const withPay = jobs.filter((j) => j.pay);
  const pay: LevelPay[] = [];
  for (const level of LEVELS) {
    const at = withPay.filter((j) => j.level === level);
    if (at.length < MIN_PAY_JOBS) continue;
    pay.push({ level, low: median(at.map((j) => j.pay![0])), high: median(at.map((j) => j.pay![1])), jobs: at.length });
  }

  return {
    open: jobs.length,
    new7: jobs.filter((j) => j.postedHoursAgo < 24 * 7).length,
    new30: jobs.filter((j) => j.postedHoursAgo < 24 * 30).length,
    settings,
    places: [...places.values()].sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name)).slice(0, MAX_PLACES),
    pay,
    payListed: withPay.length,
    visaYes,
    visaNo,
    families: [...families.entries()].map(([name, n]) => ({ name, jobs: n })).sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name)),
  };
}

export interface Trend {
  /** Open jobs on the earlier day, and how many days ago that was. */
  then: number;
  daysAgo: number;
  change: number;
}

/** Change in open jobs against the daily snapshot nearest 30 days ago (at least 7 days old). */
export function trendFrom(snapshots: { day: Date; open: number }[], openNow: number, now = Date.now()): Trend | null {
  const D = 86_400_000;
  const old = snapshots
    .map((s) => ({ ...s, daysAgo: Math.round((now - s.day.getTime()) / D) }))
    .filter((s) => s.daysAgo >= 7)
    .sort((a, b) => Math.abs(a.daysAgo - 30) - Math.abs(b.daysAgo - 30))[0];
  return old ? { then: old.open, daysAgo: old.daysAgo, change: openNow - old.open } : null;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
