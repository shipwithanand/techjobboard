"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { emptyFilters, parseQuery } from "./filters";
import { JOBS } from "./data";
import { FEATURES } from "./features";
import { ruleMatcher } from "./match";
import type { Alert, AlertFrequency, Filters, MatchResult, Profile, SavedJob, TrackerStage } from "./types";

const STORAGE_KEY = "tjb-v1";
const DAY = 86_400_000;
const HOUR = 3_600_000;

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
  const now = Date.now();
  const f = emptyFilters();
  return {
    user: null,
    profile: null,
    saved: {
      4: { stage: "Applied", since: now - 24 * DAY },
      2: { stage: "Interviewing", since: now - 6 * DAY },
      6: { stage: "Saved", since: now - HOUR },
    },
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
  const q = "go backend";
  const p = parseQuery(q);
  return { query: q, filters: { ...emptyFilters(), families: p.families, include: p.include, setting: "Remote" as const, minPay: 150 } };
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
  /** Match result per job id for the current profile; empty when no resume is loaded. */
  matchById: Record<number, MatchResult>;
  signOut: () => void;
  toggleSave: (id: number) => void;
  moveJob: (id: number, stage: TrackerStage | "remove") => void;
  markApplied: (id: number) => void;
  hideCompany: (id: string) => void;
  unhideCompany: (id: string) => void;
  addAlert: (name: string, f: Filters) => void;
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
    setHydrated(true);
  }, []);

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
  const matchById = useMemo(() => {
    const out: Record<number, MatchResult> = {};
    if (profile) for (const j of JOBS) out[j.id] = ruleMatcher.score(j, profile);
    return out;
  }, [profile]);

  const store: Store = {
    ...data,
    profile,
    matchById,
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
        families: p.families,
        include: p.include,
        level: p.level || base.level,
        setting: p.setting || base.setting,
        minPay: p.minPay || base.minPay,
      });
    },
    // Mock auth: replace with a real provider (e.g. Auth.js or Supabase) later.
    signIn: (user) => {
      setData((d) => ({ ...d, user }));
      showToast(`Signed in as ${user.email}`);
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
      setData((d) => ({ ...d, alerts: [...d.alerts, { id: crypto.randomUUID(), name, filters: structuredClone(f), frequency: "Daily digest" }] }));
      showToast("Alert saved");
    },
    setAlertFrequency: (id, freq) => setData((d) => ({ ...d, alerts: d.alerts.map((a) => (a.id === id ? { ...a, frequency: freq } : a)) })),
    deleteAlert: (id) => setData((d) => ({ ...d, alerts: d.alerts.filter((a) => a.id !== id) })),
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
}
