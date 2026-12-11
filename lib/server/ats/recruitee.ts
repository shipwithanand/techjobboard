// Recruitee public careers API (no key):
// GET https://{company}.recruitee.com/api/offers/
// One call returns every published offer with its full description.
import type { WorkSetting } from "../../types";
import { getJson, toDate, type Posting } from "./types";

interface RcLocation {
  city?: string | null;
  state?: string | null;
  state_code?: string | null;
  country?: string | null;
  country_code?: string | null;
}
export interface RcOffer extends RcLocation {
  id: number;
  title: string;
  status?: string;
  description?: string | null;
  requirements?: string | null;
  location?: string | null;
  locations?: RcLocation[];
  department?: string | null;
  remote?: boolean;
  hybrid?: boolean;
  on_site?: boolean;
  careers_url: string;
  careers_apply_url?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  employment_type_code?: string | null;
  salary?: { min?: string | number | null; max?: string | number | null; period?: string | null; currency?: string | null } | null;
  company_name?: string | null;
  translations?: Record<string, { title?: string | null; description?: string | null; requirements?: string | null }>;
}

export async function fetchRecruitee(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://${encodeURIComponent(board)}.recruitee.com/api/offers/`)) as { offers?: RcOffer[] };
  return (data.offers ?? []).filter((o) => !o.status || o.status === "published").map(mapRecruitee);
}

/** The company's display name, from its first offer. */
export async function recruiteeName(board: string): Promise<string | null> {
  const data = (await getJson(`https://${encodeURIComponent(board)}.recruitee.com/api/offers/`, 15_000)) as { offers?: RcOffer[] };
  return data.offers?.[0]?.company_name?.trim() || null;
}

// "2026-12-07 15:29:38 UTC" -> ISO
const rcDate = (s?: string | null) => toDate(s ? s.replace(/ UTC$/, "Z").replace(" ", "T") : null);

function rcLoc(l: RcLocation): string | null {
  const us = (l.country_code ?? "").toUpperCase() === "US";
  const parts = [l.city, l.state_code || l.state, us ? "USA" : l.country].map((s) => s?.trim()).filter(Boolean);
  return parts.length ? [...new Set(parts)].join(", ") : null;
}

function rcPay(s: RcOffer["salary"]): [number, number] | null {
  if (!s || (s.currency ?? "").toUpperCase() !== "USD" || !/year|annual/i.test(s.period ?? "")) return null;
  const lo = Number(s.min);
  const hi = Number(s.max) || lo;
  return lo > 0 ? [Math.round(lo / 1000), Math.round(hi / 1000)] : null;
}

export function mapRecruitee(o: RcOffer): Posting {
  const en = o.translations?.en;
  const fromList = (o.locations ?? []).map(rcLoc).filter(Boolean) as string[];
  const flat = rcLoc(o);
  let locations = [...new Set(fromList.length ? fromList : flat ? [flat] : o.location ? [o.location] : [])].slice(0, 6);
  if (o.remote) locations = locations.length ? locations.map((l) => `Remote - ${l}`) : ["Remote"];
  const workplace: WorkSetting | null = o.remote ? "Remote" : o.hybrid ? "Hybrid" : o.on_site ? "Onsite" : null;
  const description = en?.description ?? o.description ?? "";
  const requirements = en?.requirements ?? o.requirements ?? "";
  return {
    atsJobId: String(o.id),
    title: (en?.title ?? o.title).trim(),
    html: requirements ? `${description}\n<h3>Requirements</h3>${requirements}` : description,
    locations,
    department: o.department?.trim() || null,
    workplace,
    postedAt: rcDate(o.published_at) ?? rcDate(o.created_at),
    applyUrl: o.careers_apply_url ?? o.careers_url,
    postingUrl: o.careers_url,
    pay: rcPay(o.salary),
    employmentType: o.employment_type_code ?? null,
  };
}
