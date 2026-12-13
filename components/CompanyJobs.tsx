"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LEVELS } from "@/lib/constants";
import { emptyFilters } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import type { Filters, Job } from "@/lib/types";
import { JobRow } from "./JobRows";

type Chip = { id: string; label: string; n: number; test: (j: Job) => boolean; filters: Partial<Filters> };

const PAGE = 50;
const MAX_FAMILIES = 6;

/** A company's open jobs with one-tap chips (remote, kind of role, level), newest first. */
export function CompanyJobs({ slug, name, jobs }: { slug: string; name: string; jobs: Job[] }) {
  const chips = useMemo(() => {
    const out: Chip[] = [{ id: "all", label: "All", n: jobs.length, test: () => true, filters: {} }];
    const remote = jobs.filter((j) => j.setting === "Remote").length;
    if (remote && remote < jobs.length) out.push({ id: "remote", label: "Remote", n: remote, test: (j) => j.setting === "Remote", filters: { setting: "Remote" } });
    const fam = new Map<string, number>();
    for (const j of jobs) fam.set(j.family, (fam.get(j.family) ?? 0) + 1);
    if (fam.size > 1)
      for (const [f, n] of [...fam.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_FAMILIES))
        out.push({ id: `f:${f}`, label: f, n, test: (j) => j.family === f, filters: { families: [f] } });
    const lv = new Map<string, number>();
    for (const j of jobs) lv.set(j.level, (lv.get(j.level) ?? 0) + 1);
    if (lv.size > 1)
      for (const l of LEVELS) {
        const n = lv.get(l);
        if (n) out.push({ id: `l:${l}`, label: l, n, test: (j) => j.level === l, filters: { level: l } });
      }
    return out;
  }, [jobs]);

  const [on, setOn] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const chip = chips.find((c) => c.id === on) ?? chips[0];
  const list = jobs.filter(chip.test);
  const inSearch = searchHref({ ...emptyFilters(), ...chip.filters, companies: [slug] });

  return (
    <>
      {chips.length > 1 && (
        <div className="lp-chips cp-chips" role="group" aria-label={`Narrow ${name} jobs`}>
          {chips.map((c) => (
            <button key={c.id} type="button" className={`chip ${c.id === on ? "on" : ""}`} aria-pressed={c.id === on} onClick={() => { setOn(c.id); setShown(PAGE); }}>
              {c.label}<span className="n">{c.n.toLocaleString("en-US")}</span>
            </button>
          ))}
        </div>
      )}
      <h2 className="lp-h">{chip.id === "all" ? `Newest jobs at ${name}` : `${chip.label} jobs at ${name}`}</h2>
      <ul className="rows lp-rows cp-rows">{list.slice(0, shown).map((j) => <JobRow key={j.id} job={j} noCompany />)}</ul>
      <div className="acts lp-more">
        {list.length > shown && <button type="button" className="btn" onClick={() => setShown(shown + PAGE)}>Show more ({(list.length - shown).toLocaleString("en-US")} left)</button>}
        <Link href={inSearch} className="btn">Filter these in search</Link>
      </div>
    </>
  );
}
