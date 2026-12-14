import { FEATURES } from "@/lib/features";
import Link from "next/link";
import { ago, payRange } from "@/lib/filters";
import { jobPath } from "@/lib/job-url";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";

/**
 * One job as a row, like the List view in search, linking to the job's page. Used by landing pages,
 * "More jobs like this" on job pages and company pages (noCompany: the company is the page's subject,
 * so the row shows the level instead).
 */
export function JobRow({ job, noCompany = false }: { job: Job; noCompany?: boolean }) {
  const allSkills = [...job.mustHave, ...job.niceToHave];
  const skills = allSkills.slice(0, 3);
  // With AI job facts on, "+N" shows how many more; hover it to see them all.
  const more = FEATURES.aiFacts ? allSkills.length - skills.length : 0;
  const where = job.setting === "Remote" ? "Remote" : `${job.location} · ${job.setting}`;
  return (
    <li className="row">
      <Link href={jobPath(job)} prefetch={false} className={`row-body lp-row ${noCompany ? "no-logo" : ""}`}>
        {!noCompany && <CompanyLogo company={job.company} />}
        <span className="row-main">
          <b className="row-title">
            {job.title}
            {job.postedHoursAgo <= 24 && <span className="new">NEW</span>}
          </b>
          <span className="c">{noCompany ? `${where} · ${job.level}` : `${job.company.name} · ${job.setting === "Remote" ? "Remote" : job.location}`}</span>
          {job.pay && <span className="lp-mpay">{payRange(job.pay)} · {ago(job.postedHoursAgo)}</span>}
        </span>
        <span className="row-skills sk">{skills.map((s) => <span key={s}>{s}</span>)}{more > 0 && <span className="more" title={allSkills.join(", ")}>+{more}</span>}</span>
        <span className={`pay row-pay ${job.pay ? "" : "none"}`}>{job.pay ? payRange(job.pay) : "—"}</span>
        <span className="c row-age">{ago(job.postedHoursAgo)}</span>
      </Link>
    </li>
  );
}
