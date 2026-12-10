// Public job page addresses: /jobs/48213-stripe-senior-backend-engineer.
// The number is the job's id; the words are for people and search engines and may change.
import type { Job } from "./types";

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export function jobSlug(id: number, company: string, title: string): string {
  const tail = `${words(company)}-${words(title)}`.slice(0, 80).replace(/-+$/, "");
  return tail ? `${id}-${tail}` : String(id);
}

export const jobPath = (job: Pick<Job, "id" | "title"> & { company: { name: string } }) => `/jobs/${jobSlug(job.id, job.company.name, job.title)}`;

/** The id at the start of a job slug, or null. */
export function jobIdFromSlug(slug: string): number | null {
  const m = /^(\d{1,15})(?:-|$)/.exec(slug);
  return m ? Number(m[1]) : null;
}
