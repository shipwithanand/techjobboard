// SmartRecruiters public Posting API (no key for public postings):
// https://developers.smartrecruiters.com/reference/v1listpostings
// GET https://api.smartrecruiters.com/v1/companies/{company}/postings?limit=100&offset=N
// The list has no description, so each kept posting is fetched once more:
// GET https://api.smartrecruiters.com/v1/companies/{company}/postings/{id}
// Big employers list thousands of non-tech jobs, so the list is filtered to US + tech
// titles before descriptions are fetched.
import type { WorkSetting } from "../../types";
import { classifyFamily } from "../classify";
import { US_ONLY } from "../location";
import { getJson, toDate, type Posting } from "./types";

interface SrLocation {
  city?: string;
  region?: string;
  country?: string;
  remote?: boolean;
  hybrid?: boolean;
  fullLocation?: string;
}
export interface SrItem {
  id: string;
  name: string;
  releasedDate?: string;
  company?: { identifier?: string; name?: string };
  location?: SrLocation;
  department?: { label?: string };
  function?: { label?: string };
  typeOfEmployment?: { id?: string; label?: string };
}
interface SrSection {
  title?: string;
  text?: string;
}
export interface SrDetail extends SrItem {
  postingUrl?: string;
  applyUrl?: string;
  jobAd?: { sections?: Record<string, SrSection | undefined> };
}

const API = "https://api.smartrecruiters.com/v1/companies";
const MAX_LIST = Number(process.env.SR_MAX_LIST ?? 3000);
const MAX_DETAILS = Number(process.env.SR_MAX_DETAILS ?? 400);

export async function listSmartRecruiters(board: string, usOnly = US_ONLY): Promise<SrItem[]> {
  const out: SrItem[] = [];
  const country = usOnly ? "&country=us" : "";
  for (let offset = 0; offset < MAX_LIST; offset += 100) {
    const page = (await getJson(`${API}/${encodeURIComponent(board)}/postings?limit=100&offset=${offset}${country}`)) as { content?: SrItem[]; totalFound?: number };
    const items = page.content ?? [];
    out.push(...items);
    if (items.length < 100 || out.length >= (page.totalFound ?? 0)) break;
  }
  return out;
}

export async function fetchSmartRecruiters(board: string): Promise<Posting[]> {
  const list = await listSmartRecruiters(board);
  const keep = list.filter((j) => classifyFamily(j.name, j.department?.label ?? j.function?.label ?? null)).slice(0, MAX_DETAILS);
  const out: Posting[] = [];
  // A few at a time: one request per posting.
  for (let i = 0; i < keep.length; i += 5) {
    const batch = await Promise.all(
      keep.slice(i, i + 5).map(async (j) => {
        try {
          return (await getJson(`${API}/${encodeURIComponent(board)}/postings/${encodeURIComponent(j.id)}`)) as SrDetail;
        } catch {
          return j as SrDetail; // keep the posting without its description
        }
      }),
    );
    out.push(...batch.map((d) => mapSmartRecruiters(d, board)));
  }
  return out;
}

const SECTION_ORDER = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"];

function srLocation(l: SrLocation | undefined): string[] {
  if (!l) return [];
  const country = (l.country ?? "").toLowerCase() === "us" ? "USA" : (l.country ?? "").toUpperCase();
  const s = [l.city, l.region, country].map((x) => x?.trim()).filter(Boolean).join(", ") || l.fullLocation || "";
  if (!s) return l.remote ? ["Remote"] : [];
  return [l.remote ? `Remote - ${s}` : s];
}

export function mapSmartRecruiters(j: SrDetail, board: string): Posting {
  const sections = j.jobAd?.sections ?? {};
  const html = SECTION_ORDER.map((k) => sections[k])
    .filter((s): s is SrSection => !!s?.text)
    .map((s) => (s.title ? `<h3>${s.title}</h3>${s.text}` : s.text!))
    .join("\n");
  const l = j.location;
  const workplace: WorkSetting | null = l?.remote ? "Remote" : l?.hybrid ? "Hybrid" : l ? "Onsite" : null;
  return {
    atsJobId: j.id,
    title: j.name.trim(),
    html,
    locations: srLocation(l),
    department: j.department?.label ?? j.function?.label ?? null,
    workplace,
    postedAt: toDate(j.releasedDate),
    applyUrl: j.applyUrl ?? j.postingUrl ?? `https://jobs.smartrecruiters.com/${board}/${j.id}`,
    postingUrl: j.postingUrl ?? `https://jobs.smartrecruiters.com/${board}/${j.id}`,
    pay: null,
    employmentType: j.typeOfEmployment?.label ?? null,
  };
}
