"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { LEVELS, SETTINGS } from "@/lib/constants";
import { describeFilters, emptyFilters, joinQuery, payRange, phraseLabel, splitQuery, slugLabel, postedLabel, typeLabel, yoeTag } from "@/lib/filters";
import { FEATURES } from "@/lib/features";
import { useJobSearch } from "@/lib/jobs-client";
import { searchFromUrl, searchQueryString } from "@/lib/search-url";
import { CHECKED_OFTEN } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import { track } from "@/lib/track";
import type { Filters, Job, Level, WorkSetting } from "@/lib/types";
import { FiltersPanel } from "./FiltersPanel";
import { JobCard } from "./JobCard";
import { JobDetail } from "./JobDetail";
import { JobRow } from "./JobRow";
import { EmailAlertModal } from "./EmailAlertModal";
import { DailyEmail } from "./FirstJobs";
import { MatchBadge } from "./MatchBadge";
import { Sheet } from "./Sheet";
import { useNearChip } from "./NearMe";

type Open = { kind: "job"; job: Job } | { kind: "filters" } | null;

export function SearchView() {
  const { query, setQuery, runQuery, filters: F, setFilters, hidden, addAlert, profile, profileReady, matchFor, sort, setSort, user, hydrated } = useStore();
  const [text, setText] = useState(query);
  const [open, setOpen] = useState<Open>(null);
  const [view, setView] = useState<"cards" | "list">("cards");
  // The box shows the current search, also when it was restored from a link or the last visit.
  useEffect(() => setText(query), [query]);
  // A link into search from elsewhere on the site (e.g. /search?company=stripe) carries the
  // search in the address. The store only reads the address on the first page load, so
  // apply it here on every visit, before the address is rewritten from the search below.
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    if (!hydrated || urlRead) return;
    const s = searchFromUrl(new URLSearchParams(location.search));
    if (s) {
      setQuery(s.filters.q);
      setFilters(s.filters);
      if (s.sort !== "match") setSort(s.sort);
    }
    setUrlRead(true);
  }, [hydrated, urlRead, setQuery, setFilters, setSort]);
  // Keep the address in step with the search, so it can be bookmarked or shared.
  useEffect(() => {
    if (!hydrated || !urlRead) return;
    const qs = searchQueryString(F, sort);
    if (qs !== location.search.replace(/^\?/, "")) history.replaceState(history.state, "", qs ? `/search?${qs}` : "/search");
  }, [F, sort, hydrated, urlRead]);
  // Remember Cards vs List between visits.
  useEffect(() => {
    if (localStorage.getItem("tjb-view") === "list") setView("list");
  }, []);
  const chooseView = (v: "cards" | "list") => {
    setView(v);
    try {
      localStorage.setItem("tjb-view", v);
    } catch {}
  };
  const close = useCallback(() => setOpen(null), []);
  // Signed in, alerts save to the account. Signed out, "Save as alert" asks only for an email.
  const [gate, setGate] = useState<{ name: string; filters: Filters } | null>(null);
  const closeGate = useCallback(() => setGate(null), []);
  const saveAlert = () => (user ? addAlert(describeFilters(F), F) : setGate({ name: describeFilters(F), filters: F }));

  // Search runs on the server (Postgres). Match % sorting and the 70%+ filter run here, over the loaded page.
  const search = useJobSearch(F, hidden, sort === "pay" ? "pay" : "new", hydrated);
  // Count each search once it has settled for 2 seconds (not every keystroke or filter click on
  // the way), and the same search only once per visit. The plain "all jobs" list isn't a search.
  const counted = useRef(new Set<string>());
  useEffect(() => {
    if (!hydrated || search.loading || search.error || search.source !== "db") return;
    const q = describeFilters(F);
    if (q === "All tech jobs" || counted.current.has(q)) return;
    const n = search.total;
    const raw = query;
    const t = setTimeout(() => {
      counted.current.add(q);
      track("search", { q, n, raw });
    }, 2000);
    return () => clearTimeout(t);
  }, [hydrated, search.loading, search.error, search.source, search.total, F, query]);
  const results = useMemo(() => {
    let r = search.jobs;
    if (profile && F.minMatch) r = r.filter((j) => (matchFor(j)?.score ?? 0) >= F.minMatch);
    if (sort === "match" && profile) r = [...r].sort((a, b) => (matchFor(b)?.score ?? 0) - (matchFor(a)?.score ?? 0) || a.postedHoursAgo - b.postedHoursAgo);
    return r;
  }, [search.jobs, profile, F.minMatch, sort, matchFor]);
  const total = profile && F.minMatch ? results.length : search.total;
  const companyCount = search.companies;
  // Best matches over every open job (scored on the server), shown above the list.
  const [topMatches, setTopMatches] = useState<Job[]>([]);
  useEffect(() => {
    if (!profile) {
      setTopMatches([]);
      return;
    }
    let live = true;
    fetch("/api/matches?limit=3", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { jobs: [] }))
      .then((d: { jobs: Job[] }) => live && setTopMatches(d.jobs.filter((j) => (matchFor(j)?.score ?? 0) >= 60)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [profile, matchFor]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    runQuery(text, F);
  };

  const update = (patch: Partial<Filters>) => setFilters({ ...F, ...patch });
  const near = useNearChip(F, update);
  const clear = () => {
    setFilters(emptyFilters());
    setQuery("");
    setText("");
  };

  const chips: [string, boolean, () => void][] = [
    ["Posted today", F.postedWithinHours === 24, () => update({ postedWithinHours: F.postedWithinHours === 24 ? 0 : 24 })],
    ["Last 3 days", F.postedWithinHours === 72, () => update({ postedWithinHours: F.postedWithinHours === 72 ? 0 : 72 })],
    ["This week", F.postedWithinHours === 168, () => update({ postedWithinHours: F.postedWithinHours === 168 ? 0 : 168 })],
    ["Remote", F.setting === "Remote", () => update({ setting: F.setting === "Remote" ? "" : "Remote" })],
    ["$150k+", F.minPay === 150, () => update({ minPay: F.minPay === 150 ? 0 : 150 })],
    ["Sponsors visas", F.visa === "yes", () => update({ visa: F.visa === "yes" ? "" : "yes" })],
    ["Internships", F.types.includes("internship"), () => update({ types: F.types.includes("internship") ? F.types.filter((t) => t !== "internship") : [...F.types, "internship"] })],
    ...(profile ? ([["70%+ match", F.minMatch === 70, () => update({ minMatch: F.minMatch === 70 ? 0 : 70 })]] as [string, boolean, () => void][]) : []),
  ];
  const moreCount = F.families.length + F.include.length + F.exclude.length + F.stages.length + (F.visa ? 1 : 0) + F.types.length + (F.noClearance ? 1 : 0) + (F.postedWithinHours ? 1 : 0) + F.yoe.length + (F.yoe.length && F.yoeStated ? 1 : 0);

  // Removable tags that show how we read the search.
  const companyName = (slug: string) => search.jobs.find((j) => j.companyId === slug)?.company.name ?? slugLabel(slug);
  const qParts = splitQuery(F.q);
  const tags: { label: string; remove: () => void }[] = [
    ...(near.tag ? [near.tag] : []),
    ...(F.companies ?? []).map((v) => ({ label: companyName(v), remove: () => update({ companies: F.companies.filter((x) => x !== v) }) })),
    // Each title phrase gets its own tag, named for what it matches; leftover words share one.
    ...qParts.phrases.map((p) => ({ label: phraseLabel(p), remove: () => update({ q: joinQuery(qParts.phrases.filter((x) => x !== p), qParts.words) }) })),
    ...(qParts.words ? [{ label: `"${qParts.words}"`, remove: () => update({ q: joinQuery(qParts.phrases, "") }) }] : []),
    ...F.families.map((v) => ({ label: v, remove: () => update({ families: F.families.filter((x) => x !== v) }) })),
    ...(F.level ? [{ label: F.level, remove: () => update({ level: "" }) }] : []),
    ...F.include.map((v) => ({ label: v, remove: () => update({ include: F.include.filter((x) => x !== v) }) })),
    ...F.exclude.map((v) => ({ label: `No ${v}`, remove: () => update({ exclude: F.exclude.filter((x) => x !== v) }) })),
    ...(F.setting ? [{ label: F.setting, remove: () => update({ setting: "" }) }] : []),
    ...F.stages.map((v) => ({ label: v, remove: () => update({ stages: F.stages.filter((x) => x !== v) }) })),
    ...(F.minPay ? [{ label: `$${F.minPay}k+`, remove: () => update({ minPay: 0 }) }] : []),
    ...(F.postedWithinHours ? [{ label: postedLabel(F.postedWithinHours), remove: () => update({ postedWithinHours: 0 }) }] : []),
    ...(F.visa ? [{ label: F.visa === "yes" ? "Sponsors visas" : "Visa not ruled out", remove: () => update({ visa: "" }) }] : []),
    ...F.types.map((v) => ({ label: typeLabel(v), remove: () => update({ types: F.types.filter((x) => x !== v) }) })),
    ...(F.noClearance ? [{ label: "No clearance", remove: () => update({ noClearance: false }) }] : []),
    ...F.yoe.map((v) => ({ label: yoeTag(v), remove: () => update({ yoe: F.yoe.filter((x) => x !== v), yoeStated: F.yoe.length > 1 && F.yoeStated }) })),
    ...(F.yoe.length && F.yoeStated ? [{ label: "Says years", remove: () => update({ yoeStated: false }) }] : []),
    ...(F.minMatch && profile ? [{ label: `${F.minMatch}%+ match`, remove: () => update({ minMatch: 0 }) }] : []),
  ];

  // After a real search, offer the daily email once, inline (one field, no popup): after the 6th
  // job, or after the last one when there are fewer, so it never pushes the first results down.
  const mailAfter = !user && tags.length > 0 && results.length ? Math.min(5, results.length - 1) : -1;
  const mailStrip = mailAfter >= 0 ? <DailyEmail name={describeFilters(F)} filters={F} compact /> : null;

  return (
    <section className="view">
      <h1>Find your next tech job, straight from the company.</h1>

      <form className="pillbar" role="search" onSubmit={submit}>
        <div className="pf grow">
          <label htmlFor="qi">Role or skill</label>
          <input id="qi" placeholder={`e.g. senior go backend, or "data engineer" for that exact title`} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="pf">
          <label htmlFor="ws">Where</label>
          <select id="ws" value={F.setting} onChange={(e) => update({ setting: e.target.value as WorkSetting | "" })}>
            <option value="">Anywhere</option>
            {SETTINGS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="pf">
          <label htmlFor="pp">Pay at least</label>
          <select id="pp" value={[0, 100, 150, 200].includes(F.minPay) ? F.minPay : 0} onChange={(e) => update({ minPay: Number(e.target.value) })}>
            <option value={0}>Any pay</option>
            <option value={100}>$100k+</option>
            <option value={150}>$150k+</option>
            <option value={200}>$200k+</option>
          </select>
        </div>
        <div className="pf">
          <label htmlFor="lv">Level</label>
          <select id="lv" value={F.level} onChange={(e) => update({ level: e.target.value as Level | "" })}>
            <option value="">Any level</option>
            {LEVELS.map((l) => <option key={l}>{l}</option>)}
          </select>
        </div>
        <button className="go" type="submit">Search</button>
      </form>

      {FEATURES.aiMatch && hydrated && profileReady && (
        profile ? (
          <div className="resume-strip">
            <span className="rs-ic" aria-hidden="true">✨</span>
            <span>
              Matching against your profile · {profile.roles.join(", ") || "any role"} · {profile.level} · {profile.skills.length} skills
            </span>
            <Link href="/for-you" className="lnk">Your top matches</Link>
            <Link href="/profile" className="lnk">Edit</Link>
          </div>
        ) : user ? (
          <div className="resume-banner">
            <div>
              <b>See your match % on every job</b>
              <span className="c">Add your resume and answer 3 quick questions. About a minute.</span>
            </div>
            <Link href="/profile" className="btn sm p">Set up my matches</Link>
          </div>
        ) : (
          <div className="resume-banner">
            <div>
              <b>🔒 Log in to see your match % on every job</b>
              <span className="c">Free account. Add your resume once and get your top 10 new matches by email. Browsing stays open to everyone.</span>
            </div>
            <Link href="/login?next=/profile" className="btn sm p">Log in</Link>
          </div>
        )
      )}

      <div className="chips">
        {near.chip}
        {chips.map(([label, on, fn]) => (
          <button key={label} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={fn}>{label}</button>
        ))}
        <button className="chip" onClick={() => setOpen({ kind: "filters" })}>
          More filters{moreCount ? ` · ${moreCount}` : ""}
        </button>
      </div>

      {near.picker}
      <div className="und">
        {tags.length > 0 && (
          <>
            <span>{query ? `We read "${query}" as` : "Showing"}</span>
            {tags.map((t) => (
              <span className="tag" key={t.label}>
                {t.label}
                <button onClick={t.remove} aria-label={`Remove ${t.label}`}>×</button>
              </span>
            ))}
            {near.change}
            <button className="lnk save-alert" onClick={saveAlert}>🔔 Save as alert</button>
            <button className="lnk" onClick={clear}>Clear filters</button>
          </>
        )}
      </div>

      {topMatches.length > 0 && sort !== "match" && (
        <section className="top-matches" aria-label="Top matches for you">
          <div className="tm-head">
            <b>⭐ Your top matches</b>
            <Link href="/for-you" className="lnk">See all your matches →</Link>
          </div>
          <div className="tm-row">
            {topMatches.map((j) => {
              const co = j.company;
              return (
                <button key={j.id} className="tm-card" onClick={() => setOpen({ kind: "job", job: j })}>
                  <MatchBadge score={matchFor(j)!.score} />
                  <span className="tm-text">
                    <b>{j.title}</b>
                    <span className="c">{co.name} · {payRange(j.pay)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="rh">
        <b>
          {search.loading && !search.jobs.length
            ? "Searching…"
            : `${total.toLocaleString()} job${total === 1 ? "" : "s"} from ${companyCount.toLocaleString()} compan${companyCount === 1 ? "y" : "ies"}`}
        </b>
        <div className="rh-tools">
          <div className="seg" role="group" aria-label="View">
            <button className={view === "cards" ? "on" : ""} aria-pressed={view === "cards"} onClick={() => chooseView("cards")}>▦ Cards</button>
            <button className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => chooseView("list")}>☰ List</button>
          </div>
        <select aria-label="Sort" value={sort === "match" && !profile ? "new" : sort} onChange={(e) => setSort(e.target.value as "new" | "pay" | "match")}>
          {profile && <option value="match">Best match</option>}
          <option value="new">Newest first</option>
          <option value="pay">Highest pay</option>
        </select>
        </div>
      </div>

      <div className={view === "list" && results.length ? "list" : "grid"}>
        {results.length ? (
          view === "list" ? (
            <ul className="rows">
              {results.map((j, i) => (
                <Fragment key={j.id}>
                  <JobRow job={j} onOpen={() => setOpen({ kind: "job", job: j })} />
                  {i === mailAfter && <li className="mail-slot">{mailStrip}</li>}
                </Fragment>
              ))}
            </ul>
          ) : (
            results.map((j, i) => (
              <Fragment key={j.id}>
                <JobCard job={j} onOpen={() => setOpen({ kind: "job", job: j })} />
                {i === mailAfter && <div className="mail-slot">{mailStrip}</div>}
              </Fragment>
            ))
          )
        ) : search.error ? (
          <div className="empty">
            <b style={{ fontSize: "1.125rem" }}>Search is having trouble</b>
            <p className="c">{search.error} Try again in a minute.</p>
          </div>
        ) : search.loading ? null : (
          <div className="empty">
            <b style={{ fontSize: "1.125rem" }}>No jobs match yet</b>
            <p className="c">Try removing a filter, or save this search and we&apos;ll tell you when one appears.</p>
            <div className="acts" style={{ justifyContent: "center" }}>
              {tags.length > 0 && <button className="btn sm p" onClick={clear}>Clear filters</button>}
              <button className="btn sm" onClick={saveAlert}>Save as alert</button>
            </div>
          </div>
        )}
      </div>
      {search.hasMore && results.length > 0 && !(profile && F.minMatch) && (
        <div className="load-more">
          <button className="btn" onClick={search.loadMore} disabled={search.loading}>
            {search.loading ? "Loading…" : `Show more (${(search.total - search.jobs.length).toLocaleString()} left)`}
          </button>
        </div>
      )}
      <p className="sample">
        {search.source === "sample"
          ? "Sample data: made-up companies and jobs (no database connected). "
          : "Every job comes straight from the company's own hiring system and is re-checked " + CHECKED_OFTEN + ". "}
        {user ? "Your saved jobs and alerts sync to your account." : "Saved jobs stay in this browser until you log in."}
      </p>

      <EmailAlertModal pending={gate} onClose={closeGate} />

      <Sheet open={!!open} onClose={close} label={open?.kind === "filters" ? "More filters" : open ? `Job at ${open.job.company.name}` : "Details"}>
        {open?.kind === "job" && <JobDetail job={open.job} onClose={close} />}
        {open?.kind === "filters" && <FiltersPanel onClose={close} />}
      </Sheet>
    </section>
  );
}
