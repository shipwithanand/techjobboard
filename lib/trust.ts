import { checkedAgo } from "./filters";
import type { Job } from "./types";

export interface TrustParts {
  /** "Posted today", "Open 1 day", "Open 5 days", "Open 9 weeks". Reposts keep the first posted date. */
  age: string;
  /** "still live, checked 40 min ago" or "closed 2 h ago". */
  live: string;
  /** "reposted once", "reposted twice", "reposted 4 times"; null when never reposted. */
  repost: string | null;
  /** Open EVERGREEN_DAYS or more: often an always-open or pipeline ad, not one live opening. */
  evergreen: boolean;
}

/** From this many days open, a job is labelled "probably evergreen" instead of a green "still live". */
export const EVERGREEN_DAYS = 90;
export const EVERGREEN_HINT =
  "Open 90+ days. Ads this old are often always-open or pipeline postings, so there may be no live opening behind it. Worth a check before you spend time on it.";

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** The trust line's pieces for a job. `ats` adds "on Greenhouse" after "still live" (job page). */
export function trustParts(job: Pick<Job, "postedHoursAgo" | "checkedMinutesAgo" | "closed" | "reposts">, ats?: string): TrustParts {
  const days = Math.floor(job.postedHoursAgo / 24);
  const age = days < 1 ? "Posted today" : days < 70 ? `Open ${days} day${days === 1 ? "" : "s"}` : `Open ${Math.floor(days / 7)} weeks`;
  const on = ats ? ` on ${ats}` : "";
  const evergreen = !job.closed && days >= EVERGREEN_DAYS;
  const live = job.closed
    ? `closed${on} ${checkedAgo(job.checkedMinutesAgo)}`
    : evergreen
      ? `probably evergreen, still listed${on}`
      : `still live${on}, checked ${checkedAgo(job.checkedMinutesAgo)}`;
  const n = job.reposts ?? 0;
  return { age, live, repost: n > 0 ? `reposted ${times(n)}` : null, evergreen };
}

export function trustLine(job: Parameters<typeof trustParts>[0], ats?: string): string {
  const p = trustParts(job, ats);
  return [p.age, p.live, p.repost].filter(Boolean).join(" · ");
}
