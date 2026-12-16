"use client";

import { useState } from "react";
import { ago, payRange } from "@/lib/filters";
import type { Job } from "@/lib/types";
import { CompanyLogo } from "./CompanyLogo";

/**
 * Home "before / after". Rules: every "here" line must stay true of the product; no numbers we can't
 * back; never name another job site or a hiring system. The "typical listing" is a made-up example
 * and is labelled as one.
 */

/** A made-up listing of the kind people complain about. Not any real site or company. */
function TypicalCard() {
  return (
    <div className="bx-card bx-bad">
      <div className="bx-top">
        <span className="bx-logo" aria-hidden="true">?</span>
        <div>
          <b>Software Engineer</b>
          <span className="c">Confidential company · via staffing agency</span>
        </div>
        <span className="bx-flag">Promoted</span>
      </div>
      <ul className="bx-facts">
        <li><span className="no">✕</span>Pay not listed</li>
        <li><span className="no">✕</span>Posted 30+ days ago, maybe filled</li>
        <li><span className="no">✕</span>Reposted 4 times</li>
        <li><span className="no">✕</span>Create an account to apply</li>
      </ul>
    </div>
  );
}

/** A real job from today's list, as it shows here. */
function OurCard({ job }: { job: Job }) {
  return (
    <div className="bx-card bx-good">
      <div className="bx-top">
        <CompanyLogo company={job.company} />
        <div>
          <b>{job.title}</b>
          <span className="c">{job.company.name} · {job.location}</span>
        </div>
        <span className="pay">{payRange(job.pay)}</span>
      </div>
      <ul className="bx-facts">
        <li><span className="yes">✓</span>Pay shown up front</li>
        <li><span className="yes">✓</span>Posted {ago(job.postedHoursAgo)}, checked through the day</li>
        <li><span className="yes">✓</span>Straight from {job.company.name}, no agency</li>
        <li><span className="yes">✓</span>Apply opens {job.company.name}&apos;s own page</li>
      </ul>
    </div>
  );
}

/** A: the same kind of job, two ways, side by side. */
export function BeforeAfterCards({ job }: { job: Job | undefined }) {
  if (!job) return null;
  return (
    <section className="bx" aria-labelledby="bx-a">
      <h2 id="bx-a">Same job hunt. Less junk.</h2>
      <div className="bx-pair">
        <figure>
          <figcaption>A typical listing elsewhere <span className="c">(example)</span></figcaption>
          <TypicalCard />
        </figure>
        <div className="bx-vs" aria-hidden="true">vs</div>
        <figure>
          <figcaption>The same search here <span className="c">(live job)</span></figcaption>
          <OurCard job={job} />
        </figure>
      </div>
    </section>
  );
}

/** B: one card, a switch flips it between "elsewhere" and "here". */
export function BeforeAfterSwitch({ job }: { job: Job | undefined }) {
  const [here, setHere] = useState(true);
  if (!job) return null;
  return (
    <section className="bx bx-switch" aria-labelledby="bx-b">
      <h2 id="bx-b">See the difference</h2>
      <div className="bx-toggle" role="group" aria-label="Compare">
        <button className={!here ? "on bad" : ""} aria-pressed={!here} onClick={() => setHere(false)}>Typical job site</button>
        <button className={here ? "on" : ""} aria-pressed={here} onClick={() => setHere(true)}>techjobboard</button>
      </div>
      <div className="bx-one">{here ? <OurCard job={job} /> : <TypicalCard />}</div>
      <p className="c bx-note">{here ? "A real job from today's list." : "A made-up example of what people often run into."}</p>
    </section>
  );
}

/** C: a slim band. Three "no more" pills that turn into what you get here. */
const SWAPS = [
  ["Reposts by agencies", "Straight from the company"],
  ["Ghost jobs", "Checked 6 times a day"],
  ["Hidden pay", "Pay shown when listed"],
  ["Sign-up walls", "Apply on the company's page"],
];
export function BeforeAfterStrip() {
  return (
    <section className="bx bx-strip" aria-labelledby="bx-c">
      <h2 id="bx-c">Job hunting, minus the junk</h2>
      <ul>
        {SWAPS.map(([a, b]) => (
          <li key={a}>
            <s>{a}</s>
            <span className="bx-arr" aria-hidden="true">→</span>
            <b>{b}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
