// Ashby public job board API: https://developers.ashbyhq.com/docs/public-job-posting-api
// GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true
import type { WorkSetting } from "../../types";
import { pickBand, type PayBand } from "../pay";
import { getJson, toDate, type Posting } from "./types";

interface AshbyComp {
  compensationType?: string;
  interval?: string;
  currencyCode?: string;
  minValue?: number | null;
  maxValue?: number | null;
}
interface AshbyJob {
  id: string;
  title: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: { location: string }[];
  publishedAt?: string;
  isListed?: boolean;
  isRemote?: boolean;
  workplaceType?: string;
  jobUrl: string;
  applyUrl?: string;
  descriptionHtml?: string;
  compensation?: { compensationTiers?: { title?: string | null; components?: AshbyComp[] }[]; summaryComponents?: AshbyComp[] };
}

export async function fetchAshby(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`)) as { jobs?: AshbyJob[] };
  return (data.jobs ?? []).filter((j) => j.isListed !== false).map(mapAshby);
}

const WORKPLACE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", onsite: "Onsite" };

const isYearlyUsd = (c: AshbyComp) => c.compensationType === "Salary" && c.currencyCode === "USD" && /YEAR/i.test(c.interval ?? "") && !!c.minValue;

/** Pay tiers are usually location zones ("San Francisco, Seattle or New York", "Zone A"): pick the job's own. */
export function ashbyPay(j: AshbyJob, locations: string[]): [number, number] | null {
  const bands: PayBand[] = (j.compensation?.compensationTiers ?? []).flatMap((t) =>
    (t.components ?? []).filter(isYearlyUsd).map((c) => ({ lo: c.minValue! / 1000, hi: (c.maxValue ?? c.minValue!) / 1000, label: t.title ?? "", before: "" })),
  );
  if (!bands.length) {
    for (const c of (j.compensation?.summaryComponents ?? []).filter(isYearlyUsd)) bands.push({ lo: c.minValue! / 1000, hi: (c.maxValue ?? c.minValue!) / 1000, label: "", before: "" });
  }
  return pickBand(bands, locations);
}

export function mapAshby(j: AshbyJob): Posting {
  const wt = (j.workplaceType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const locations = [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean).slice(0, 6) as string[];
  return {
    atsJobId: j.id,
    title: j.title.trim(),
    html: j.descriptionHtml ?? "",
    locations,
    department: j.team ?? j.department ?? null,
    workplace: WORKPLACE[wt] ?? (j.isRemote ? "Remote" : null),
    postedAt: toDate(j.publishedAt),
    applyUrl: j.applyUrl ?? `${j.jobUrl.replace(/\/$/, "")}/application`,
    postingUrl: j.jobUrl,
    pay: ashbyPay(j, locations),
    employmentType: j.employmentType ?? null,
  };
}
