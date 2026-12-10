// Lever Postings API: https://github.com/lever/postings-api
// GET https://api.lever.co/v0/postings/{site}?mode=json
// Boards hosted in Lever's EU region use api.eu.lever.co: register them as "eu:{site}".
import type { WorkSetting } from "../../types";
import { getJson, toDate, type Posting } from "./types";

interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  description?: string;
  descriptionBody?: string;
  lists?: { text: string; content: string }[];
  additional?: string;
  categories?: { commitment?: string; department?: string; location?: string; team?: string; allLocations?: string[] };
  workplaceType?: string;
  salaryRange?: { currency?: string; interval?: string; min?: number; max?: number };
  country?: string;
}

export async function fetchLever(board: string): Promise<Posting[]> {
  const [region, site] = board.startsWith("eu:") ? ["api.eu.lever.co", board.slice(3)] : ["api.lever.co", board];
  const data = (await getJson(`https://${region}/v0/postings/${encodeURIComponent(site)}?mode=json`)) as LeverJob[];
  return (Array.isArray(data) ? data : []).map(mapLever);
}

const WORKPLACE: Record<string, WorkSetting> = { remote: "Remote", hybrid: "Hybrid", "on-site": "Onsite", onsite: "Onsite" };

export function mapLever(j: LeverJob): Posting {
  const html = [
    j.descriptionBody ?? j.description ?? "",
    ...(j.lists ?? []).map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`),
    j.additional ?? "",
  ].join("\n");
  const s = j.salaryRange;
  const yearly = s && s.currency === "USD" && /year|annual/i.test(s.interval ?? "") && s.min && s.max;
  const locs = j.categories?.allLocations?.length ? j.categories.allLocations : j.categories?.location ? [j.categories.location] : [];
  return {
    atsJobId: j.id,
    title: j.text.trim(),
    html,
    locations: locs,
    department: j.categories?.team ?? j.categories?.department ?? null,
    workplace: WORKPLACE[(j.workplaceType ?? "").toLowerCase()] ?? null,
    postedAt: toDate(j.createdAt),
    applyUrl: j.applyUrl ?? `${j.hostedUrl.replace(/\/$/, "")}/apply`,
    postingUrl: j.hostedUrl,
    pay: yearly ? [Math.round(s!.min! / 1000), Math.round(s!.max! / 1000)] : null,
    employmentType: j.categories?.commitment ?? null,
  };
}
