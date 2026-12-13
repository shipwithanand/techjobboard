// The /search page's address holds the search, so a link or bookmark opens the same results.
// The last search is also kept in this browser, so a returning visitor starts where they left off.
import { LEVELS, SETTINGS, STAGES } from "./constants";
import { emptyFilters } from "./filters";
import { fromSearchParams, toSearchParams } from "./search-params";
import type { Filters, Level, Stage, WorkSetting } from "./types";

export type PageSort = "new" | "pay" | "match";

export interface SavedSearch {
  query: string;
  filters: Filters;
  sort: PageSort;
}

const LAST_KEY = "tjb-last-search";

/** Query string for /search (no leading "?"). Leaves out paging and hidden companies, which are private. */
export function searchQueryString(f: Filters, sort: PageSort): string {
  const p = toSearchParams(f, [], sort === "pay" ? "pay" : "new", 0);
  p.delete("limit");
  return p.toString();
}

export const searchHref = (f: Filters, sort: PageSort = "new") => {
  const qs = searchQueryString(f, sort);
  return qs ? `/search?${qs}` : "/search";
};

const PAGE_KEYS = ["q", "family", "level", "setting", "state", "stage", "include", "exclude", "minPay", "within", "visa", "type", "noClearance", "exp", "expStated", "company", "sort"];

/** The search in a /search address, or null when the address has none. Unknown values are dropped. */
export function searchFromUrl(p: URLSearchParams): SavedSearch | null {
  if (!PAGE_KEYS.some((k) => p.has(k))) return null;
  const { filters, sort } = fromSearchParams(p);
  // Accept "senior" as well as "Senior" for hand-typed links.
  const pick = <T extends string>(v: string, all: readonly T[]) => all.find((x) => x.toLowerCase() === v.toLowerCase()) ?? "";
  const clean: Filters = {
    ...filters,
    level: pick(filters.level, LEVELS) as Level | "",
    setting: pick(filters.setting, SETTINGS) as WorkSetting | "",
    stages: filters.stages.map((s) => pick(s, STAGES)).filter(Boolean) as Stage[],
  };
  return { query: "", filters: clean, sort };
}

export function readLastSearch(): SavedSearch | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<SavedSearch>;
    return {
      query: typeof s.query === "string" ? s.query : "",
      filters: { ...emptyFilters(), ...(s.filters ?? {}) },
      sort: s.sort === "pay" || s.sort === "match" ? s.sort : "new",
    };
  } catch {
    return null;
  }
}

export function saveLastSearch(s: SavedSearch) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(s));
  } catch {}
}
