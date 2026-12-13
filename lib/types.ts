export type Level = "Intern" | "New grad" | "Mid" | "Senior" | "Staff+";
export type WorkSetting = "Remote" | "Hybrid" | "Onsite";
export type Stage = "Startup" | "Growth" | "Public";
export type EmploymentType = "full_time" | "part_time" | "contract" | "internship" | "temporary";
/** "open" = hide jobs that say they can't sponsor; "yes" = only jobs that say they sponsor. */
export type VisaFilter = "" | "open" | "yes";
/** Years of experience a posting asks for, grouped by its minimum. */
export type YoeBucket = "0-1" | "2-4" | "5-7" | "8+";
export type Ats = "Greenhouse" | "Lever" | "Ashby" | "Workable" | "SmartRecruiters" | "Workday" | "Gem" | "Rippling" | "Recruitee" | "iCIMS" | "Eightfold" | "Amazon" | "Oracle" | "BambooHR" | "Jobvite";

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

/** What we know about the job seeker, read from their resume and edited by them. Stays in the browser. */
export interface Profile {
  fileName: string;
  uploadedAt: number;
  skills: string[];
  years: number;
  level: Level;
  /** Preferred work setting; "" means no preference. */
  setting: WorkSetting | "";
  /** Lowest pay they'd take, in thousands of USD; 0 means no minimum. */
  minPay: number;
}

export type FitStatus = "good" | "partial" | "miss";

export interface MatchPart {
  key: "skills" | "nice" | "level" | "location" | "pay";
  label: string;
  /** Points earned and available for this part. */
  points: number;
  max: number;
  status: FitStatus;
  detail: string;
}

export interface MatchResult {
  /** 0 to 100. */
  score: number;
  parts: MatchPart[];
  matchedSkills: string[];
  missingSkills: string[];
  matchedNice: string[];
}
