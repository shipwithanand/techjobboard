// Greenhouse Job Board API: https://developers.greenhouse.io/job-board.html
// GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
import { decodeEntities } from "../text";
import { getJson, toDate, type Posting } from "./types";

interface GhJob {
  id: number;
  title: string;
  updated_at?: string;
  first_published?: string;
  location?: { name?: string };
  absolute_url: string;
  content?: string;
  departments?: { name: string }[];
  offices?: { name: string; location?: string | null }[];
  metadata?: unknown;
}

export async function fetchGreenhouse(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`)) as { jobs?: GhJob[] };
  return (data.jobs ?? []).map((j) => mapGreenhouse(j, board));
}

export function mapGreenhouse(j: GhJob, board?: string): Posting {
  const loc = j.location?.name?.trim();
  const offices = (j.offices ?? []).map((o) => o.location || o.name).filter(Boolean) as string[];
  return {
    atsJobId: String(j.id),
    title: j.title.trim(),
    // Greenhouse sends the description HTML entity-encoded.
    html: decodeEntities(j.content ?? ""),
    locations: loc ? [loc, ...offices.filter((o) => o !== loc && !loc.includes(o))].slice(0, 6) : offices,
    department: j.departments?.[0]?.name ?? null,
    workplace: null,
    postedAt: toDate(j.first_published) ?? toDate(j.updated_at),
    // Greenhouse's hosted form works for every board, even ones whose posting page lives on a custom careers site.
    applyUrl: board ? `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${j.id}` : j.absolute_url,
    postingUrl: j.absolute_url,
    pay: null,
    employmentType: null,
  };
}
