export type Level = "New grad" | "Mid" | "Senior" | "Staff+";
export type WorkSetting = "Remote" | "Hybrid" | "Onsite";
export type Stage = "Startup" | "Growth" | "Public";
export type Ats = "Greenhouse" | "Lever" | "Ashby" | "Workable" | "SmartRecruiters" | "Workday";

export interface Company {
  id: string;
  name: string;
  color: string;
  stage: Stage;
  size: string;
  industry: string;
  ats: Ats;
  office: string;
  openRoles: number;
}

export interface Job {
  id: number;
  companyId: string;
  title: string;
  family: string;
  level: Level;
  yoe: string;
  setting: WorkSetting;
  location: string;
  /** Pay band in thousands of USD, [min, max]. */
  pay: [number, number];
  /** Hours since the job was first posted. */
  postedHoursAgo: number;
  /** Minutes since we last checked the posting is live on the ATS. */
  checkedMinutesAgo: number;
  mustHave: string[];
  niceToHave: string[];
  onCall: boolean;
  summary: string[];
  applyUrl: string;
}

export interface Filters {
  families: string[];
  level: Level | "";
  setting: WorkSetting | "";
  stages: Stage[];
  include: string[];
  exclude: string[];
  minPay: number;
  postedWithinHours: number;
  noOnCall: boolean;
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
