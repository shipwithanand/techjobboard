import { EVERGREEN_HINT, trustParts } from "@/lib/trust";
import type { Job } from "@/lib/types";

/** "Open 5 days · still live, checked 40 min ago · reposted twice". Behind FEATURES.trustLine. */
export function TrustLine({ job, ats, className = "" }: { job: Job; ats?: string; className?: string }) {
  const p = trustParts(job, ats);
  return (
    <span className={`trust ${job.closed ? "closed" : p.evergreen ? "evergreen" : ""} ${className}`} title={p.evergreen ? EVERGREEN_HINT : undefined}>
      <span className="dot" aria-hidden="true" />
      <span>{p.age}</span>
      <span className="sep" aria-hidden="true"> · </span>
      <span className="live">{p.live}</span>
      {p.repost && (
        <>
          <span className="sep" aria-hidden="true"> · </span>
          <span className="repost" title="Taken down and posted again in the last 2 weeks. We keep the first posted date.">{p.repost}</span>
        </>
      )}
    </span>
  );
}
