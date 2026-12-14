import Link from "next/link";
import type { ReactNode } from "react";
import type { Profile } from "@/lib/types";
import { stateName } from "@/lib/us-states";

/**
 * What matching works from, as a side box: onboarding's "Your profile so far", the profile page's
 * Save rail and For You's "Matching on". Lines with nothing said yet show a dash.
 */
export function MatchProfileCard({ profile: p, title, edit, children }: { profile: Profile; title: string; edit?: boolean; children?: ReactNode }) {
  const where = [p.setting || "Any setting", p.homeState ? `lives in ${stateName(p.homeState)}${p.setting !== "Remote" && p.relocate ? ", would move" : ""}` : ""].filter(Boolean).join(" · ");
  const rules = [p.noClearance && "no clearance", p.noContract && "no contract"].filter(Boolean).join(", ");
  return (
    <section className="box lp-side mp-card">
      <div className="mp-card-top">
        <h2 className="bh">{title}</h2>
        {edit && <Link href="/profile" className="lnk">Edit</Link>}
      </div>
      <dl className="mp-dl">
        <dt>Roles</dt>
        <dd>{p.roles.length ? p.roles.join(", ") : <span className="c">Any</span>}</dd>
        <dt>Titles</dt>
        <dd>{p.titles?.length ? p.titles.join(", ") : <span className="c">—</span>}</dd>
        <dt>Level</dt>
        <dd>{p.level} · {p.years} yr{p.years === 1 ? "" : "s"}</dd>
        <dt>Skills</dt>
        <dd>
          {p.skills.length ? (
            <span className="mp-sk">{p.skills.slice(0, 8).map((s) => <span key={s}>{s}</span>)}{p.skills.length > 8 && <span className="c">+{p.skills.length - 8}</span>}</span>
          ) : <span className="c">—</span>}
        </dd>
        <dt>Where</dt>
        <dd>{where}</dd>
        <dt>Pay</dt>
        <dd>{p.minPay ? `$${p.minPay}k or more` : <span className="c">No minimum</span>}</dd>
        <dt>Visa</dt>
        <dd>{p.needsVisa ? "Needs sponsorship" : <span className="c">Not needed</span>}</dd>
        <dt>Skipping</dt>
        <dd>
          {p.avoidSkills.length || rules ? (
            <span className="mp-sk no">{p.avoidSkills.map((s) => <span key={s}>{s}</span>)}{rules && <span className="c">{rules}</span>}</span>
          ) : <span className="c">—</span>}
        </dd>
        <dt>Email</dt>
        <dd>{p.dailyEmail ? "Top 10 each morning" : <span className="c">Off</span>}</dd>
      </dl>
      {children}
    </section>
  );
}
