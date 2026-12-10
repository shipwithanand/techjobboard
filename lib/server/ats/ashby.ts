// Ashby public job board API: https://developers.ashbyhq.com/docs/public-job-posting-api
// GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true
import type { WorkSetting } from "../../types";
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
  compensation?: { compensationTiers?: { components?: AshbyComp[] }[]; summaryComponents?: AshbyComp[] };
}

export async function fetchAshby(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`)) as { jobs?: AshbyJob[] };
  return (data.jobs ?? []).filter((j) => j.isListed !== false).map(mapAshby);
}

const WORKPLACE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", onsite: "Onsite" };

function ashbyPay(j: AshbyJob): [number, number] | null {
  const comps = [
    ...(j.compensation?.summaryComponents ?? []),
    ...(j.compensation?.compensationTiers ?? []).flatMap((t) => t.components ?? []),
  ].filter((c) => c.compensationType === "Salary" && c.currencyCode === "USD" && /YEAR/i.test(c.interval ?? "") && c.minValue);
  if (!comps.length) return null;
  const lo = Math.min(...comps.map((c) => c.minValue!));
  const hi = Math.max(...comps.map((c) => c.maxValue ?? c.minValue!));
  return [Math.round(lo / 1000), Math.round(hi / 1000)];
}

export function mapAshby(j: AshbyJob): Posting {
  const wt = (j.workplaceType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return {
    atsJobId: j.id,
    title: j.title.trim(),
    html: j.descriptionHtml ?? "",
    locations: [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean).slice(0, 6) as string[],
    department: j.team ?? j.department ?? null,
    workplace: WORKPLACE[wt] ?? (j.isRemote ? "Remote" : null),
    postedAt: toDate(j.publishedAt),
    applyUrl: j.applyUrl ?? `${j.jobUrl.replace(/\/$/, "")}/application`,
    postingUrl: j.jobUrl,
    pay: ashbyPay(j),
    employmentType: j.employmentType ?? null,
  };
}
