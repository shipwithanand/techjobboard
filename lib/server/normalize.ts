// One posting from any ATS -> one row in our jobs table (or null if it isn't a tech role).
import { createHash } from "node:crypto";
import { findSkills } from "../skills";
import type { Level, WorkSetting } from "../types";
import type { Posting } from "./ats/types";
import { classifyFamily, classifyLevel, classifySetting, readClearance, readEmploymentType, readOnCall, readPay, readVisa, readYoe, type EmploymentType } from "./classify";
import { cleanLocations, isOpenToUs, US_ONLY } from "./location";
import { splitSections } from "./text";
import { statesFor } from "./us-states";

export interface NormalizedJob {
  atsJobId: string;
  title: string;
  family: string;
  level: Level;
  yoe: string;
  setting: WorkSetting;
  location: string;
  locations: string[];
  /** US state codes from the locations, e.g. ["TX"]. */
  states: string[];
  department: string | null;
  payMin: number | null;
  payMax: number | null;
  skillsMust: string[];
  skillsNice: string[];
  onCall: boolean;
  responsibilities: string[];
  requirements: string[];
  description: string;
  applyUrl: string;
  postingUrl: string;
  postedAt: Date;
  dedupeKey: string;
  visaSponsorship: "yes" | "no" | null;
  employmentType: EmploymentType | null;
  clearanceRequired: boolean;
  contentHash: string;
}

const MAX_DESCRIPTION = 20_000;

/**
 * Part of every job's content hash. Bump it after changing what normalize() reads,
 * and the next collector run rewrites every open job with the new fields.
 */
export const NORMALIZE_VERSION = 8; // 8: rewrite every job once so posted_at dates pulled back by req churn are fixed

export const normTitle = (t: string) =>
  t
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(sr\.?)\b/g, "senior")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();

function displayLocation(locations: string[], setting: WorkSetting): string {
  if (!locations.length) return setting === "Remote" ? "Remote" : "Not listed";
  const first = locations[0];
  return locations.length > 1 ? `${first} +${locations.length - 1}` : first;
}

export function normalize(raw: Posting, companySlug: string, now = new Date(), opts: { strict?: boolean; usOnly?: boolean } = {}): NormalizedJob | null {
  const p: Posting = { ...raw, locations: cleanLocations(raw.locations, opts.usOnly ?? US_ONLY) };
  const family = classifyFamily(p.title, p.department, opts);
  if (!family) return null;
  // US only for now: skip jobs with no US location (remote jobs open to the US stay).
  if ((opts.usOnly ?? US_ONLY) && !isOpenToUs(p.locations)) return null;

  const sec = splitSections(p.html);
  const text = sec.text;
  const yoe = readYoe(text);
  const setting = classifySetting(p.workplace, p.locations, text);

  // Skills: "preferred" sections are nice-to-have, everything else is a must.
  const prefText = sec.bySection.preferred ?? "";
  const restText = Object.entries(sec.bySection)
    .filter(([k]) => !["preferred", "benefits", "about", "pay"].includes(k))
    .map(([, v]) => v)
    .join("\n");
  const must = findSkills(`${p.title}\n${restText}`);
  const nice = findSkills(prefText).filter((s) => !must.includes(s));

  const pay = p.pay ?? readPay(text, p.locations);
  const posted = p.postedAt && p.postedAt.getTime() <= now.getTime() + 3_600_000 ? p.postedAt : now;
  const location = displayLocation(p.locations, setting);
  // Responsibilities feed the job's summary; fall back to the first paragraph-ish bullets.
  const responsibilities = sec.responsibilities.length ? sec.responsibilities : [];

  const job: Omit<NormalizedJob, "contentHash"> = {
    atsJobId: p.atsJobId,
    title: p.title,
    family,
    level: classifyLevel(p.title, yoe.min),
    yoe: yoe.label,
    setting,
    location,
    locations: p.locations,
    states: statesFor(p.locations),
    department: p.department,
    payMin: pay?.[0] ?? null,
    payMax: pay?.[1] ?? null,
    skillsMust: must.slice(0, 10),
    skillsNice: nice.slice(0, 8),
    onCall: readOnCall(text),
    responsibilities: responsibilities.slice(0, 12),
    requirements: [...sec.requirements, ...sec.preferred].slice(0, 16),
    description: text.slice(0, MAX_DESCRIPTION),
    applyUrl: p.applyUrl,
    postingUrl: p.postingUrl,
    postedAt: posted,
    dedupeKey: `${companySlug}|${normTitle(p.title)}|${(p.locations[0] ?? setting).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`,
    visaSponsorship: readVisa(text),
    employmentType: readEmploymentType(p.employmentType, p.title),
    clearanceRequired: readClearance(p.title, text),
  };
  // Hash what we show, so unchanged postings don't rewrite their row every run.
  // posted_at is left out: it never changes after we first see a job.
  // states is left out too: it follows from locations, and existing rows get it from backfillStates().
  const { postedAt: _posted, states: _states, ...shown } = job;
  const contentHash = createHash("sha1").update(`v${NORMALIZE_VERSION}|${JSON.stringify(shown)}`).digest("hex");
  return { ...job, contentHash };
}
