"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "./auth-client";
import { emptyFilters, parseQuery } from "./filters";
import { FEATURES } from "./features";
import { scoreJob } from "./ai-match";
import { companyOfJob } from "./jobs-client";
import { track } from "./track";
import { readLastSearch, saveLastSearch, searchFromUrl } from "./search-url";
import type { Alert, AlertFrequency, Filters, Job, MatchResult, Profile, SavedJob, TrackerStage } from "./types";

// v2: job ids now come from the database, so saved ids from the sample-data version are dropped.
const STORAGE_KEY = "tjb-v2";

export interface User {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

type PendingAlert = { name: string; filters: Filters };

interface Persisted {
  saved: Record<number, SavedJob>;
  hidden: string[];
  alerts: Alert[];
  /**
   * The account this browser's saved/hidden/alerts mirror, or null while signed out.
   * Signed-out data is copied into the account once, on the first sign-in here.
   */
  syncedUser: string | null;
  /** A search a signed-out person tried to save as an alert. Kept here (not in memory) so it
   *  survives the trip to Google or to the email link, which may open in a new tab. */
  pendingAlert: PendingAlert | null;
}

function seed(): Persisted {
  return { saved: {}, hidden: [], alerts: [], syncedUser: null, pendingAlert: null };
}

type ServerData = Pick<Persisted, "saved" | "hidden" | "alerts">;

async function api(body?: unknown): Promise<ServerData | { ok: boolean }> {
  const res = await fetch("/api/me", body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`/api/me ${res.status}`);
  return res.json();
}

const withFullFilters = (alerts: Alert[]) => alerts.map((a) => ({ ...a, filters: { ...emptyFilters(), ...a.filters } }));

function initialSearch() {
  return { query: "", filters: emptyFilters() };
}

interface Store extends Omit<Persisted, "syncedUser" | "pendingAlert"> {
  /** Browser data loaded (search, saved jobs...). */
  hydrated: boolean;
  /** We know whether someone is signed in. */
  authReady: boolean;
  /** The signed-in person, or null. */
  user: User | null;
  query: string;
  filters: Filters;
  setQuery: (q: string) => void;
  setFilters: (f: Filters | ((f: Filters) => Filters)) => void;
  /** Turn free text into filters on top of `base` (default: no filters) and make it the current search. */
  runQuery: (q: string, base?: Filters) => void;
  /** The signed-in person's matching profile (AI matching); null before onboarding or when signed out. */
  profile: Profile | null;
  /** We know whether the signed-in person has a profile. */
  profileReady: boolean;
  /** Save the profile to the account (onboarding's last step, or the profile page). Throws on failure. */
  saveProfile: (p: Profile) => Promise<void>;
  /** Delete the profile from the account. */
  removeProfile: () => Promise<void>;
  /** Update the profile in this browser after the server already changed it (e.g. "Not for me" reasons). */
  patchProfile: (p: Partial<Profile>) => void;
  sort: SortKey;
  setSort: (s: SortKey) => void;
  /** Match result for a job against the current profile; undefined when no resume is loaded. */
  matchFor: (job: Job) => MatchResult | undefined;
  signOut: () => Promise<void>;
  toggleSave: (id: number) => void;
  moveJob: (id: number, stage: TrackerStage | "remove") => void;
  markApplied: (id: number) => void;
  hideCompany: (id: string) => void;
  unhideCompany: (id: string) => void;
  /** Save a search as an alert. Logged-in users only; does nothing when signed out. */
  addAlert: (name: string, f: Filters) => void;
  /** Remember a search a signed-out person tried to save; it becomes an alert when they sign in. */
  setPendingAlert: (a: PendingAlert | null) => void;
  setAlertFrequency: (id: string, freq: AlertFrequency) => void;
  deleteAlert: (id: string) => void;
  toast: string;
  showToast: (t: string, ms?: number) => void;
}

export type SortKey = "new" | "pay" | "match";

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<Persisted>(seed);
  const session = authClient.useSession();
  const sessionUser = session.data?.user;
  const user = useMemo<User | null>(
    () => (sessionUser ? { id: sessionUser.id, email: sessionUser.email, name: sessionUser.name || sessionUser.email, image: sessionUser.image } : null),
    [sessionUser?.id, sessionUser?.email, sessionUser?.name, sessionUser?.image], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const authReady = !session.isPending;
  const [hydrated, setHydrated] = useState(false);
  const init = useMemo(initialSearch, []);
  const [query, setQuery] = useState(init.query);
  const [filters, setFilters] = useState<Filters>(init.filters);
  const [toast, setToast] = useState("");
  // null = not chosen yet, which means newest first.
  const [sortChoice, setSort] = useState<SortKey | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const syncing = useRef<string | null>(null);

  // Load from localStorage after mount so server and client HTML match.
  useEffect(() => {
    let next = seed();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // Older versions kept a mock user and a demo alert here; drop both.
        // Older versions kept a resume profile here (now saved to the account).
        const { user: _old, profile: _oldProfile, ...rest } = parsed;
        next = { ...next, ...rest, alerts: withFullFilters((parsed.alerts ?? []).filter((a: Alert) => a.id !== "a1")) };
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

  const showToast = useCallback((t: string, ms = 1800) => {
    setToast(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), ms);
  }, []);

  // Sign-in and sign-out: load the account's data into this browser.
  useEffect(() => {
    if (!hydrated || !authReady) return;
    if (!user) {
      // Signed out (here or elsewhere, or the session expired): don't leave the account's data on this device.
      if (data.syncedUser) setData((d) => ({ ...seed(), pendingAlert: d.pendingAlert }));
      return;
    }
    if (syncing.current === user.id) return;
    syncing.current = user.id;
    // Signed-out data on this browser is copied into the account once. Data left from another
    // account (signed out elsewhere) is never copied.
    const first = data.syncedUser === null;
    const pending = data.pendingAlert;
    const pendingAlert: Alert | null = pending
      ? { id: crypto.randomUUID(), name: pending.name, filters: structuredClone(pending.filters), frequency: "Daily digest" }
      : null;
    // First sign-in on this browser: copy what was saved while signed out. Later: just load.
    const run = first
      ? api({ merge: { saved: data.saved, hidden: data.hidden, alerts: [...data.alerts, ...(pendingAlert ? [pendingAlert] : [])] } })
      : (pendingAlert ? api({ op: "alert.add", alert: pendingAlert }) : Promise.resolve()).then(() => api());
    run
      .then((r) => {
        const s = r as ServerData;
        setData((d) => ({ ...d, saved: s.saved, hidden: s.hidden, alerts: withFullFilters(s.alerts), syncedUser: user.id, pendingAlert: null }));
        if (pending) showToast(`Alert saved for "${pending.name}"`, 3000);
        else if (first) showToast(`Signed in as ${user.email}`);
      })
      .catch(() => {
        syncing.current = null;
        showToast("Couldn't load your saved jobs. Refresh to try again.", 4000);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, authReady, user?.id]);

  /** Send one change to the account (when signed in). The screen already shows it. */
  const push = (op: Record<string, unknown>) => {
    if (!user || data.syncedUser !== user.id) return;
    api(op).catch(() => showToast("Couldn't save that change. Check your connection.", 3500));
  };

  // AI matching is for signed-in users only: their profile lives in the account.
  const [profileState, setProfileState] = useState<{ user: string; profile: Profile | null } | null>(null);
  useEffect(() => {
    if (!FEATURES.aiMatch || !user) {
      setProfileState(null);
      return;
    }
    let live = true;
    fetch("/api/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`/api/profile ${r.status}`))))
      .then((d: { profile: Profile | null }) => live && setProfileState({ user: user.id, profile: d.profile }))
      .catch(() => live && setProfileState({ user: user.id, profile: null }));
    return () => {
      live = false;
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const profile = FEATURES.aiMatch && user && profileState?.user === user.id ? profileState.profile : null;
  const profileReady = !FEATURES.aiMatch || (authReady && (!user || profileState?.user === user.id));
  const matchFor = useMemo(() => {
    const cache = new Map<number, MatchResult>();
    return (job: Job) => {
      if (!profile) return undefined;
      if (!cache.has(job.id)) cache.set(job.id, scoreJob(job, profile));
      return cache.get(job.id);
    };
  }, [profile]);
  const dropMatchView = () => {
    setFilters((f) => ({ ...f, minMatch: 0 }));
    setSort((s) => (s === "match" ? null : s));
  };

  const { syncedUser: _s, pendingAlert: _p, ...shown } = data;
  const store: Store = {
    ...shown,
    user,
    authReady,
    profile,
    profileReady,
    matchFor,
    sort: sortChoice ?? "new",
    setSort,
    saveProfile: async (p) => {
      if (!user) throw new Error("Not signed in");
      const res = await fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: p }) });
      if (!res.ok) throw new Error(`Couldn't save (${res.status})`);
      const d = (await res.json()) as { profile: Profile };
      setProfileState({ user: user.id, profile: d.profile });
    },
    patchProfile: (p) => setProfileState((st) => (st?.profile ? { ...st, profile: { ...st.profile, ...p } } : st)),
    removeProfile: async () => {
      if (!user) return;
      const res = await fetch("/api/profile", { method: "DELETE" });
      if (!res.ok) throw new Error(`Couldn't remove (${res.status})`);
      setProfileState({ user: user.id, profile: null });
      dropMatchView();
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
    signOut: async () => {
      await authClient.signOut().catch(() => {});
      syncing.current = null;
      // Forget the account's data and the resume, so the next person on this device can't see them.
      setData(seed());
      setProfileState(null);
      dropMatchView();
      showToast("Signed out");
      // Account pages (tracker, alerts) make no sense signed out, so go home.
      router.push("/");
    },
    toggleSave: (id) => {
      const wasSaved = !!data.saved[id];
      if (!wasSaved) track("save", { jobId: id, company: companyOfJob(id) });
      push({ op: "save", jobId: id, stage: wasSaved ? null : "Saved", since: Date.now() });
      setData((d) => {
        const saved = { ...d.saved };
        if (saved[id]) delete saved[id];
        else saved[id] = { stage: "Saved", since: Date.now() };
        return { ...d, saved };
      });
      showToast(wasSaved ? "Removed from tracker" : "Saved to your tracker");
    },
    moveJob: (id, stage) => {
      push({ op: "save", jobId: id, stage: stage === "remove" ? null : stage, since: Date.now() });
      setData((d) => {
        const saved = { ...d.saved };
        if (stage === "remove") delete saved[id];
        else saved[id] = { stage, since: Date.now() };
        return { ...d, saved };
      });
    },
    markApplied: (id) => {
      const cur = data.saved[id];
      if (!cur || cur.stage === "Saved") push({ op: "save", jobId: id, stage: "Applied", since: Date.now() });
      setData((d) => {
        const cur = d.saved[id];
        if (cur && cur.stage !== "Saved") return d;
        return { ...d, saved: { ...d.saved, [id]: { stage: "Applied", since: Date.now() } } };
      });
      showToast("Opened the company's site · moved to Applied");
    },
    hideCompany: (id) => {
      if (!data.hidden.includes(id)) track("hide", { company: id });
      push({ op: "hide", company: id, hidden: true });
      setData((d) => ({ ...d, hidden: d.hidden.includes(id) ? d.hidden : [...d.hidden, id] }));
    },
    unhideCompany: (id) => {
      push({ op: "hide", company: id, hidden: false });
      setData((d) => ({ ...d, hidden: d.hidden.filter((x) => x !== id) }));
    },
    addAlert: (name, f) => {
      if (!user) return;
      const alert: Alert = { id: crypto.randomUUID(), name, filters: structuredClone(f), frequency: "Daily digest" };
      push({ op: "alert.add", alert });
      setData((d) => ({ ...d, alerts: [...d.alerts, alert] }));
      showToast("Alert saved");
    },
    setAlertFrequency: (id, freq) => {
      push({ op: "alert.update", id, frequency: freq });
      setData((d) => ({ ...d, alerts: d.alerts.map((a) => (a.id === id ? { ...a, frequency: freq } : a)) }));
    },
    deleteAlert: (id) => {
      push({ op: "alert.delete", id });
      setData((d) => ({ ...d, alerts: d.alerts.filter((a) => a.id !== id) }));
    },
    setPendingAlert: (a) => setData((d) => ({ ...d, pendingAlert: a ? { name: a.name, filters: structuredClone(a.filters) } : null })),
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
}
