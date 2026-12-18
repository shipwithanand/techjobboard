"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ago } from "@/lib/filters";
import type { CompanyListItem } from "@/lib/server/company-pages";
import { CompanyLogo } from "./CompanyLogo";

type Sort = "jobs" | "new" | "name";
const SORTS: { id: Sort; label: string }[] = [
  { id: "jobs", label: "Most jobs" },
  { id: "new", label: "Newest job" },
  { id: "name", label: "A to Z" },
];

/** The /companies list: every company is in the page's HTML; typing and chips only filter it. */
export function CompanyDirectory({ companies }: { companies: CompanyListItem[] }) {
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState(false);
  const [visa, setVisa] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [sort, setSort] = useState<Sort>("jobs");

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = companies.filter(
      (c) =>
        words.every((w) => c.name.toLowerCase().includes(w) || c.slug.includes(w)) &&
        (!remote || c.remote > 0) &&
        (!visa || c.visa > 0) &&
        (!fresh || c.newestHoursAgo < 24 * 7),
    );
    if (sort === "name") return [...out].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "new") return [...out].sort((a, b) => a.newestHoursAgo - b.newestHoursAgo || b.open - a.open);
    return out;
  }, [companies, q, remote, visa, fresh, sort]);

  return (
    <>
      <div className="co-tools">
        <input
          type="search"
          className="co-search"
          placeholder="Find a company"
          aria-label="Find a company"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="co-sort">
          <span className="c">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      </div>
      <div className="chips">
        <button className={`chip ${remote ? "on" : ""}`} aria-pressed={remote} onClick={() => setRemote(!remote)}>Has remote jobs</button>
        <button className={`chip ${visa ? "on" : ""}`} aria-pressed={visa} onClick={() => setVisa(!visa)}>Sponsors visas</button>
        <button className={`chip ${fresh ? "on" : ""}`} aria-pressed={fresh} onClick={() => setFresh(!fresh)}>Posted this week</button>
      </div>
      <p className="c" aria-live="polite">{shown.length === companies.length ? `${companies.length} companies` : `${shown.length} of ${companies.length} companies`}</p>

      {shown.length ? (
        <ul className="co-grid">
          {shown.map((c) => (
            <li key={c.slug} className="co-dir">
              {/* The card opens the company's page; "See jobs" is the shortcut straight into search. */}
              <Link href={`/companies/${encodeURIComponent(c.slug)}`} prefetch={false} className="co-card">
                <CompanyLogo company={{ id: c.slug, name: c.name, color: c.color, domain: c.domain, stage: null, size: null, industry: c.industry, ats: "Greenhouse", openRoles: c.open }} />
                <span className="co-main">
                  <b>{c.name}</b>
                  <span className="c">
                    {c.open} open job{c.open === 1 ? "" : "s"}
                    {c.remote > 0 && ` · ${c.remote} remote`}
                    {c.visa > 0 && " · sponsors"}
                  </span>
                  <span className="c co-age">Newest {ago(c.newestHoursAgo)}</span>
                </span>
              </Link>
              <Link href={`/search?company=${encodeURIComponent(c.slug)}`} prefetch={false} className="lnk co-prof">See {c.open === 1 ? "the job" : `all ${c.open} jobs`} in search</Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="box"><p className="c">No company matches. Try fewer words or turn off a filter.</p></div>
      )}
    </>
  );
}
