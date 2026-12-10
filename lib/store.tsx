"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { emptyFilters, parseQuery } from "./filters";
import { FEATURES } from "./features";
import { ruleMatcher } from "./match";
import { readLastSearch, saveLastSearch, searchFromUrl } from "./search-url";
import type { Alert, AlertFrequency, Filters, Job, MatchResult, Profile, SavedJob, TrackerStage } from "./types";

// v2: job ids now come from the database, so saved ids from the sample-data version are dropped.
const STORAGE_KEY = "tjb-v2";

export interface User {
  email: string;
  name: string;
  provider: "email" | "google";
}

interface Persisted {
  user: User | null;
  /** Parsed resume profile. Only skills and preferences are kept, never the file itself. */
  profile: Profile | null;
  saved: Record<number, SavedJob>;
  hidden: string[];
  alerts: Alert[];
}

function seed(): Persisted {
  const f = emptyFilters();
  return {
    user: null,
    profile: null,
    saved: {},
    hidden: [],
    alerts: [
      {
        id: "a1",
        name: "Senior · Backend · Go · Remote · $150k+",
        filters: { ...f, families: ["Backend"], level: "Senior", include: ["Go"], setting: "Remote", minPay: 150 },
        frequency: "Instant",
      },
    ],
  };
}

function initialSearch() {
  return { query: "", filters: emptyFilters() };
}

interface Store extends Persisted {
  hydrated: boolean;
  query: string;
  filters: Filters;
  setQuery: (q: string) => void;
  setFilters: (f: Filters | ((f: Filters) => Filters)) => void;
  /** Turn free text into filters on top of `base` (default: no filters) and make it the current search. */
  runQuery: (q: string, base?: Filters) => void;
  signIn: (user: User) => void;
  setProfile: (p: Profile | null) => void;
  sort: SortKey;
  setSort: (s: SortKey) => void;
  /** Match result for a job against the current profile; undefined when no resume is loaded. */
  matchFor: (job: Job) => MatchResult | undefined;
  signOut: () => void;
  toggleSave: (id: number) => void;
  moveJob: (id: number, stage: TrackerStage | "remove") => void;
  markApplied: (id: number) => void;
  hideCompany: (id: string) => void;
  unhideCompany: (id: string) => void;
  /** Save a search as an alert. Logged-in users only; does nothing when signed out. */
  addAlert: (name: string, f: Filters) => void;
  /** Remember a search a signed-out person tried to save; it becomes an alert when they sign in. */
  setPendingAlert: (a: { name: string; filters: Filters } | null) => void;
  setAlertFrequency: (id: string, freq: AlertFrequency) => void;
  deleteAlert: (id: string) => void;
  toast: string;
  showToast: (t: string) => void;
}

export type SortKey = "new" | "pay" | "match";

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Persisted>({ user: null, profile: null, saved: {}, hidden: [], alerts: [] });
  const [hydrated, setHydrated] = useState(false);
  const init = useMemo(initialSearch, []);
  const [query, setQuery] = useState(init.query);
  const [filters, setFilters] = useState<Filters>(init.filters);
  const [toast, setToast] = useState("");
  // null = not chosen yet, which means newest first.
  const [sortChoice, setSort] = useState<SortKey | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingAlert = useRef<{ name: string; filters: Filters } | null>(null);

  // Load from localStorage after mount so server and client HTML match.
  useEffect(() => {
    let next = seed();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        next = { ...next, ...parsed, alerts: (parsed.alerts ?? next.alerts).map((a: Alert) => ({ ...a, filters: { ...emptyFilters(), ...a.filters } })) };
      }
    } catch {}
    setData(next);
    // Start from the search in the address (a shared link or bookmark), else from this browser's last search.
    const fromUrl = location.pathname === "/search" ? searchFromUrl(new URLSearchParams(location.search)) : null;
    const start = fromUrl ?? readLastSearch();
    if (start) {
      setQuery(start.query || start.filters.q);
      setFilters(start.filters);
      setSort(start.sort === "new" ? null : start.sort);
    }
    setHydrated(true);
  }, []);

  // Remember the search and sort for next time.
  useEffect(() => {
    if (hydrated) saveLastSearch({ query, filters, sort: sortChoice ?? "new" });
  }, [hydrated, query, filters, sortChoice]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }, [data, hydrated]);

  const showToast = useCallback((t: string) => {
    setToast(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 1800);
  }, []);

  // Resume matching is for signed-in users only.
  const profile = FEATURES.resumeMatch && data.user ? data.profile : null;
  const matchFor = useMemo(() => {
    const cache = new Map<number, MatchResult>();
    return (job: Job) => {
      if (!profile) return undefined;
      if (!cache.has(job.id)) cache.set(job.id, ruleMatcher.score(job, profile));
      return cache.get(job.id);
    };
  }, [profile]);

  const store: Store = {
    ...data,
    profile,
    matchFor,
    sort: sortChoice ?? "new",
    setSort,
    setProfile: (profile) => {
      setData((d) => ({ ...d, profile }));
      if (!profile) {
        setFilters((f) => ({ ...f, minMatch: 0 }));
        setSort((s) => (s === "match" ? null : s));
      }
    },
    hydrated,
    query,
    filters,
    setQuery,
    setFilters,
    toast,
    showToast,
    runQuery: (raw, base = emptyFilters()) => {
      const q = raw.trim();
      const p = parseQuery(q);
      setQuery(q);
      // Words in the query win; the pill's dropdowns (in base) fill the rest.
      setFilters({
        ...base,
        q: p.rest,
        families: p.families,
        include: p.include,
        level: p.level || base.level,
        setting: p.setting || base.setting,
        minPay: p.minPay || base.minPay,
      });
    },
    // Mock auth: replace with a real provider (e.g. Auth.js or Supabase) later.
    signIn: (user) => {
      const pending = pendingAlert.current;
      pendingAlert.current = null;
      setData((d) => ({
        ...d,
        user,
        alerts: pending
          ? [...d.alerts, { id: crypto.randomUUID(), name: pending.name, filters: structuredClone(pending.filters), frequency: "Daily digest" }]
          : d.alerts,
      }));
      showToast(pending ? `Signed in · alert saved for "${pending.name}"` : `Signed in as ${user.email}`);
    },
    signOut: () => {
      // Forget the resume too, so the next person on this device can't see it.
      setData((d) => ({ ...d, user: null, profile: null }));
      setFilters((f) => ({ ...f, minMatch: 0 }));
      setSort((s) => (s === "match" ? null : s));
      showToast("Signed out");
    },
    toggleSave: (id) => {
      const wasSaved = !!data.saved[id];
      setData((d) => {
        const saved = { ...d.saved };
        if (saved[id]) delete saved[id];
        else saved[id] = { stage: "Saved", since: Date.now() };
        return { ...d, saved };
      });
      showToast(wasSaved ? "Removed from tracker" : "Saved to your tracker");
    },
    moveJob: (id, stage) =>
      setData((d) => {
        const saved = { ...d.saved };
        if (stage === "remove") delete saved[id];
        else saved[id] = { stage, since: Date.now() };
        return { ...d, saved };
      }),
    markApplied: (id) => {
      setData((d) => {
        const cur = d.saved[id];
        if (cur && cur.stage !== "Saved") return d;
        return { ...d, saved: { ...d.saved, [id]: { stage: "Applied", since: Date.now() } } };
      });
      showToast("Opened the company's site · moved to Applied");
    },
    hideCompany: (id) => setData((d) => ({ ...d, hidden: d.hidden.includes(id) ? d.hidden : [...d.hidden, id] })),
    unhideCompany: (id) => setData((d) => ({ ...d, hidden: d.hidden.filter((x) => x !== id) })),
    addAlert: (name, f) => {
      if (!data.user) return;
      setData((d) => ({ ...d, alerts: [...d.alerts, { id: crypto.randomUUID(), name, filters: structuredClone(f), frequency: "Daily digest" }] }));
      showToast("Alert saved");
    },
    setAlertFrequency: (id, freq) => setData((d) => ({ ...d, alerts: d.alerts.map((a) => (a.id === id ? { ...a, frequency: freq } : a)) })),
    deleteAlert: (id) => setData((d) => ({ ...d, alerts: d.alerts.filter((a) => a.id !== id) })),
    setPendingAlert: (a) => {
      pendingAlert.current = a ? { name: a.name, filters: structuredClone(a.filters) } : null;
    },
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
}
