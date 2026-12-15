"use client";

import { useEffect, useState, type ReactNode } from "react";

type Tab = "jobs" | "about";

/** Two tabs on a company page: its jobs and about the company. Both are in the page HTML (for Google); #about opens the second. */
export function CompanyTabs({ name, jobsCount, jobs, about }: { name: string; jobsCount: number; jobs: ReactNode; about: ReactNode }) {
  const [tab, setTab] = useState<Tab>("jobs");
  useEffect(() => {
    // Only "#about" and no hash switch tabs; other hashes (in-page links) leave the tab alone.
    const read = () => {
      if (location.hash === "#about") setTab("about");
      else if (!location.hash) setTab("jobs");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const pick = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", t === "about" ? "#about" : location.pathname + location.search);
  };
  return (
    <>
      <div className="cp-tabs" role="tablist" aria-label={`${name} page`}>
        <button type="button" role="tab" id="tab-jobs" aria-controls="panel-jobs" aria-selected={tab === "jobs"} className={tab === "jobs" ? "on" : ""} onClick={() => pick("jobs")}>
          Jobs <span className="n">{jobsCount.toLocaleString("en-US")}</span>
        </button>
        <button type="button" role="tab" id="tab-about" aria-controls="panel-about" aria-selected={tab === "about"} className={tab === "about" ? "on" : ""} onClick={() => pick("about")}>
          About {name}
        </button>
      </div>
      <div role="tabpanel" id="panel-jobs" aria-labelledby="tab-jobs" hidden={tab !== "jobs"}>{jobs}</div>
      <div role="tabpanel" id="panel-about" aria-labelledby="tab-about" hidden={tab !== "about"}>{about}</div>
    </>
  );
}
