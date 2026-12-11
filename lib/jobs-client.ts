"use client";

// Browser side of the jobs API: search with paging, counts, and look-up by id.
import { useEffect, useRef, useState } from "react";
import { toSearchParams, type ApiSort } from "./search-params";
import type { Filters, Job } from "./types";

export const PAGE_SIZE = 30;

// Every job we've loaded, so the tracker and hidden-company list can show names without refetching.
const seen = new Map<number, Job>();
const companyNames = new Map<string, string>();
function remember(jobs: Job[]) {
  for (const j of jobs) {
    seen.set(j.id, j);
    companyNames.set(j.companyId, j.company.name);
  }
}
export const companyName = (slug: string) => companyNames.get(slug) ?? slug.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

interface SearchResponse {
  jobs: Job[];
  total: number;
  companies: number;
  source: "db" | "sample";
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
  return res.json();
}

export interface SearchState {
  jobs: Job[];
  total: number;
  companies: number;
  source: "db" | "sample" | null;
  loading: boolean;
  error: string;
  hasMore: boolean;
  loadMore: () => void;
}

/** Runs the search on the server whenever filters, hidden companies or sort change. */
export function useJobSearch(f: Filters, hidden: string[], sort: ApiSort, enabled = true): SearchState {
  const key = toSearchParams(f, hidden, sort, PAGE_SIZE).toString();
  const [state, setState] = useState<Omit<SearchState, "loadMore" | "hasMore">>({ jobs: [], total: 0, companies: 0, source: null, loading: true, error: "" });
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setState((s) => ({ ...s, loading: true, error: "" }));
    // Small debounce so typing in filters doesn't fire a request per keystroke.
    const t = setTimeout(() => {
      fetchJson<SearchResponse>(`/api/jobs?${key}`, c.signal)
        .then((r) => {
          remember(r.jobs);
          setState({ jobs: r.jobs, total: r.total, companies: r.companies, source: r.source, loading: false, error: "" });
        })
        .catch((e) => {
          if (e.name !== "AbortError") setState((s) => ({ ...s, loading: false, error: e.message }));
        });
    }, 120);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [key, enabled]);

  const loadMore = () => {
    if (state.loading) return;
    const p = new URLSearchParams(key);
    p.set("offset", String(state.jobs.length));
    setState((s) => ({ ...s, loading: true }));
    fetchJson<SearchResponse>(`/api/jobs?${p}`)
      .then((r) => {
        remember(r.jobs);
        setState((s) => {
          const ids = new Set(s.jobs.map((j) => j.id));
          return { ...s, jobs: [...s.jobs, ...r.jobs.filter((j) => !ids.has(j.id))], total: r.total, loading: false };
        });
      })
      .catch((e) => setState((s) => ({ ...s, loading: false, error: e.message })));
  };

  return { ...state, hasMore: state.jobs.length < state.total, loadMore };
}

/** Just the number of jobs that match (for "Show N jobs" and alert counts). */
export function useJobCount(f: Filters, hidden: string[]): number | null {
  const key = toSearchParams(f, hidden, "new", 0).toString();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(() => {
      fetchJson<SearchResponse>(`/api/jobs?${key}`, c.signal)
        .then((r) => setN(r.total))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [key]);
  return n;
}

/** Jobs by id, open or closed. Uses what's already loaded, fetches the rest. */
export function useJobsById(ids: number[]): { jobs: Record<number, Job>; loading: boolean } {
  const key = [...ids].sort((a, b) => a - b).join(",");
  const [jobs, setJobs] = useState<Record<number, Job>>({});
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const want = key ? key.split(",").map(Number) : [];
    if (!want.length) {
      setJobs({});
      return;
    }
    const c = new AbortController();
    setLoading(true);
    // Always refetch so closed jobs show as closed.
    fetchJson<{ jobs: Job[] }>(`/api/jobs?ids=${key}`, c.signal)
      .then((r) => {
        remember(r.jobs);
        setJobs(Object.fromEntries(r.jobs.map((j) => [j.id, j])));
        setLoading(false);
      })
      .catch((e) => {
        if (e.name === "AbortError") return;
        setJobs(Object.fromEntries(want.filter((id) => seen.has(id)).map((id) => [id, seen.get(id)!])));
        setLoading(false);
      });
    return () => c.abort();
  }, [key]);
  return { jobs, loading };
}

/** The company slug of a job loaded on this page, if any. */
export const companyOfJob = (id: number): string | undefined => seen.get(id)?.companyId;
