// Reasons someone can give in "Report this job". Shared by the form and the API.
export const REPORT_REASONS = [
  { id: "expired", label: "Closed or expired", hint: "The apply page says it's filled, or the link is dead" },
  { id: "fake", label: "Fake or scam", hint: "Not a real job, or asks for money or personal details" },
  { id: "not_tech", label: "Not a software role", hint: "Sales, support, hardware, ops..." },
  { id: "wrong_details", label: "Wrong details", hint: "Location, pay, level or visa info is wrong" },
  { id: "other", label: "Something else", hint: "Tell us in the note" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

export const isReportReason = (v: unknown): v is ReportReason => REPORT_REASONS.some((r) => r.id === v);

export const REPORT_NOTE_MAX = 500;
