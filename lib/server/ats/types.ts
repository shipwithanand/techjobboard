import type { WorkSetting } from "../../types";

export type AtsName = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "gem" | "rippling" | "recruitee" | "icims" | "eightfold" | "amazon" | "oracle" | "bamboohr" | "jobvite" | "careersite";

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
  /**
   * Still open, and we already hold it: keep the stored row as it is. Set by fetchers that
   * skip re-reading descriptions of known jobs (Workday); title and locations are from the list.
   */
  unchanged?: boolean;
}

/** What the collector already knows about a board, so a fetcher can skip work. */
export interface FetchContext {
  /** ats_job_ids of jobs we hold as open for this board. */
  known?: Set<string>;
  /**
   * Time (ms since epoch) after which readers that make many requests stop starting new ones
   * and return what they have: a call on the site must end inside the host's time limit.
   */
  stopAt?: number;
}

export class AtsError extends Error {
  constructor(message: string, public status: number | null) {
    super(message);
  }
}

export const UA = "TechJobBoardBot/1.0 (+https://github.com/shipwithanand/techjobboard)";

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
