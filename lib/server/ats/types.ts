import type { WorkSetting } from "../../types";

export type AtsName = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters";

/** One posting as read from an ATS, before we normalize it. */
export interface Posting {
  atsJobId: string;
  title: string;
  /** Full description as HTML (already un-escaped). */
  html: string;
  locations: string[];
  department: string | null;
  /** When the ATS says so directly. */
  workplace: WorkSetting | null;
  postedAt: Date | null;
  /** Straight to the application form when the ATS lets us; otherwise the posting page. */
  applyUrl: string;
  /** The job's own page (description + apply button), often on the company's site. */
  postingUrl: string;
  /** Yearly USD band in thousands, when the ATS gives it as data. */
  pay: [number, number] | null;
  employmentType: string | null;
}

export class AtsError extends Error {
  constructor(message: string, public status: number | null) {
    super(message);
  }
}

const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";

export async function getJson(url: string, timeoutMs = 25_000): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (e) {
    throw new AtsError(`fetch failed: ${(e as Error).message}`, null);
  }
  if (!res.ok) throw new AtsError(`HTTP ${res.status} from ${new URL(url).host}`, res.status);
  try {
    return await res.json();
  } catch {
    throw new AtsError("response was not JSON", res.status);
  }
}

export const toDate = (v: unknown): Date | null => {
  if (v == null || v === "") return null;
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
};
