"use client";

import { searchSummary, type ClientKind } from "./events";
import { posthogReady } from "./posthog";

/**
 * Counts one anonymous action in PostHog, when it's set up. Fire and forget: never waits and
 * never throws. Uses the visit's PostHog instance, so events line up with its page views.
 */
export function track(kind: ClientKind, data: { jobId?: number; company?: string; q?: string; raw?: string; n?: number } = {}): void {
  // Sample data (no database) has no real jobs to count.
  if (data.jobId !== undefined && data.jobId <= 0) return;
  posthogReady
    ?.then((ph) =>
      ph.capture(kind, {
        job_id: data.jobId,
        company: data.company,
        q: data.q === undefined ? undefined : searchSummary(data.q),
        // What the person typed, before it was turned into filters ("java developer" -> Java).
        raw_query: data.raw ? searchSummary(data.raw) : undefined,
        results: data.n,
        zero_results: kind === "search" ? data.n === 0 : undefined,
      }),
    )
    .catch(() => {});
}
