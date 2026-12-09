import { ALL_SKILLS } from "./skills";

// Role families the classifier assigns (see lib/server/classify.ts).
export const FAMILIES = [
  "Software",
  "Backend",
  "Frontend",
  "Full-stack",
  "Mobile",
  "ML / AI",
  "Data",
  "Infra / SRE",
  "Security",
  "Embedded",
  "QA / Test",
  "Eng management",
];
export const STAGES = ["Startup", "Growth", "Public"] as const;
export const LEVELS = ["Intern", "New grad", "Mid", "Senior", "Staff+"] as const;
export const SETTINGS = ["Remote", "Hybrid", "Onsite"] as const;
/** Skills you can filter on: the same dictionary the collector tags jobs with. */
export const STACK = ALL_SKILLS;
