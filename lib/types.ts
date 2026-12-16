export type Level = "Intern" | "New grad" | "Mid" | "Senior" | "Staff+";
export type WorkSetting = "Remote" | "Hybrid" | "Onsite";
export type Stage = "Startup" | "Growth" | "Public";
export type EmploymentType = "full_time" | "part_time" | "contract" | "internship" | "temporary";
/** "open" = hide jobs that say they can't sponsor; "yes" = only jobs that say they sponsor. */
export type VisaFilter = "" | "open" | "yes";
/** Years of experience a posting asks for, grouped by its minimum. */
export type YoeBucket = "0-1" | "2-4" | "5-7" | "8+";
export type Ats = "Greenhouse" | "Lever" | "Ashby" | "Workable" | "SmartRecruiters" | "Workday" | "Gem" | "Rippling" | "Recruitee" | "iCIMS" | "Eightfold" | "Amazon" | "Oracle" | "BambooHR" | "Jobvite" | "Career site";

export interface Company {
  /** Our slug for the company, e.g. "stripe". */
  id: string;
  name: string;
  color: string;
  stage: Stage | null;
  size: string | null;
  industry: string | null;
  ats: Ats;
  /** Open tech roles we currently list for this company. */
  openRoles: number;
  /** Company website, used for the logo; null = show the first letter. */
  domain?: string | null;
}

export interface Job {
  id: number;
  companyId: string;
  company: Company;
  title: string;
  family: string;
  level: Level;
  yoe: string;
  setting: WorkSetting;
  location: string;
  /** US state codes the job is in (AI matching only); missing when not known. */
  states?: string[];
  /** Yearly pay band in thousands of USD, [min, max]; null when the posting doesn't say. */
  pay: [number, number] | null;
  /** Hours since the job was first posted. */
  postedHoursAgo: number;
  /** Minutes since we last checked the posting is live on the ATS. */
  checkedMinutesAgo: number;
  /** True once the job has gone from the company's board. */
  closed?: boolean;
  /** Times the same role (title + location) was posted again in the last 2 weeks; first posted date is kept. */
  reposts?: number;
  mustHave: string[];
  niceToHave: string[];
  onCall: boolean;
  /** What the posting says about visa sponsorship; null = doesn't say. */
  visa?: "yes" | "no" | null;
  /** null = the posting doesn't say (usually full-time). */
  employmentType?: EmploymentType | null;
  clearance?: boolean;
  /** What the job involves: the posting's responsibilities, or its first sentences about the role. */
  summary: string[];
  /** The AI's 3-line read of the job (what you'd do, the stack, the team); only with FEATURES.aiFacts. */
  aiSummary?: string[];
  /** What they ask for: the posting's requirements and nice-to-haves (first few). */
  wants?: string[];
  /** Straight to the application form where the ATS allows it. */
  applyUrl: string;
  /** The original posting page, when it differs from applyUrl. */
  postingUrl?: string;
}

export interface Filters {
  /** Free-text words left over after parsing the query into filters; matched with full-text search. */
  q: string;
  families: string[];
  level: Level | "";
  setting: WorkSetting | "";
  stages: Stage[];
  include: string[];
  exclude: string[];
  minPay: number;
  postedWithinHours: number;
  visa: VisaFilter;
  /** Empty = any. "full_time" also matches jobs that don't say. */
  types: EmploymentType[];
  noClearance: boolean;
  /** Empty = any. Jobs that don't say how many years are kept unless their title rules them out. */
  yoe: YoeBucket[];
  /** With yoe set: drop jobs that don't say how many years. */
  yoeStated: boolean;
  /** Only jobs at these companies (our slugs, e.g. "stripe"). Empty = any company. */
  companies: string[];
  /** "Near me": only jobs in this US state (two-letter code). With setting Remote, remote jobs too. "" = anywhere. */
  state: string;
  /** Only show jobs at or above this match %, when a resume is loaded. 0 = off. */
  minMatch: number;
}

export const TRACKER_STAGES = ["Saved", "Applied", "Interviewing", "Offer", "Ghosted"] as const;
export type TrackerStage = (typeof TRACKER_STAGES)[number];

export interface SavedJob {
  stage: TrackerStage;
  /** Epoch ms when the job entered its current stage. */
  since: number;
}

export type AlertFrequency = "Instant" | "Daily digest" | "Weekly" | "Off";

export interface Alert {
  id: string;
  name: string;
  filters: Filters;
  frequency: AlertFrequency;
}

/**
 * What a signed-in job seeker told us in onboarding (AI matching). Saved to their account.
 * The resume file itself is never uploaded or kept: the browser reads its text, the AI reads
 * that once, and only what is below is saved.
 */
export interface Profile {
  /** Name of the resume file the AI read; "" when they skipped the resume. */
  resumeName: string;
  /** Role families they want (from FAMILIES), up to 3. Empty = any. */
  roles: string[];
  /** Job titles they want, typed freely ("Java Developer"); up to 5. Matching titles score higher. Empty = none. */
  titles: string[];
  level: Level;
  years: number;
  skills: string[];
  /** Preferred work setting; "" means no preference. */
  setting: WorkSetting | "";
  /** Lowest pay they'd take, in thousands of USD; 0 means no minimum. */
  minPay: number;
  /** Hide jobs that say they can't sponsor a visa. */
  needsVisa: boolean;
  /** Deal-breakers: hide jobs that need a security clearance / contract jobs. */
  noClearance: boolean;
  noContract: boolean;
  /** Email their 10 best new matches every morning. */
  dailyEmail: boolean;
  /** Two sentences the AI wrote from the resume; used for "Why do I fit?". */
  summary: string;
  /** Skills or stacks they'd rather not work with: jobs that require one are left out. */
  avoidSkills: string[];
  /** Two-letter US state they live in; "" = not said. On-site and hybrid jobs elsewhere score lower. */
  homeState: string;
  /** Open to moving for an on-site or hybrid job. */
  relocate: boolean;
}

export type FitStatus = "good" | "partial" | "miss";

export interface MatchPart {
  key: "skills" | "nice" | "role" | "level" | "location" | "pay";
  label: string;
  /** Points earned and available for this part. */
  points: number;
  max: number;
  status: FitStatus;
  detail: string;
}

export interface MatchResult {
  /** 0 to 100, after any cap. */
  score: number;
  /** The parts added up, before any cap. */
  total?: number;
  /** Set when the job fails one of the person's must-haves: the score is held at max, for these reasons. */
  cap?: { max: number; reasons: string[] };
  parts: MatchPart[];
  matchedSkills: string[];
  missingSkills: string[];
  matchedNice: string[];
  /** How well the title matches one they want: 1 full, 0.5 close, 0 no (or no titles given). */
  titleMatch?: number;
}
