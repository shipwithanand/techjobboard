// Filters <-> URL query string for /api/jobs. Shared by the browser and the route.
import { COMPANY_SLUG, emptyFilters, isYoeBucket, YOE_BUCKETS } from "./filters";
import { isStateCode } from "./us-states";
import type { EmploymentType, Filters, Level, Stage, VisaFilter, WorkSetting } from "./types";

export type ApiSort = "new" | "pay";

export function toSearchParams(f: Filters, hidden: string[], sort: ApiSort, limit: number, offset = 0): URLSearchParams {
  const p = new URLSearchParams();
  const list = (k: string, v: string[]) => v.length && p.set(k, v.join(","));
  if (f.q) p.set("q", f.q);
  list("family", f.families);
  if (f.level) p.set("level", f.level);
  if (f.setting) p.set("setting", f.setting);
  if (f.state) p.set("state", f.state);
  list("stage", f.stages);
  list("include", f.include);
  list("exclude", f.exclude);
  if (f.minPay) p.set("minPay", String(f.minPay));
  if (f.postedWithinHours) p.set("within", String(f.postedWithinHours));
  if (f.visa) p.set("visa", f.visa);
  list("type", f.types);
  if (f.noClearance) p.set("noClearance", "1");
  if (f.yoe?.length) {
    // Same order every time, so equal searches share a URL (and the CDN cache).
    list("exp", YOE_BUCKETS.map((b) => b.id).filter((b) => f.yoe.includes(b)));
    if (f.yoeStated) p.set("expStated", "1");
  }
  list("company", f.companies ?? []);
  list("hidden", hidden);
  if (sort !== "new") p.set("sort", sort);
  p.set("limit", String(limit));
  if (offset) p.set("offset", String(offset));
  return p;
}

export function fromSearchParams(p: URLSearchParams) {
  const list = (k: string) => (p.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30);
  const num = (k: string, d: number, max: number) => {
    const n = Number(p.get(k));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : d;
  };
  const filters: Filters = {
    ...emptyFilters(),
    q: (p.get("q") ?? "").slice(0, 200),
    families: list("family"),
    level: (p.get("level") ?? "") as Level | "",
    setting: (p.get("setting") ?? "") as WorkSetting | "",
    state: isStateCode((p.get("state") ?? "").toUpperCase()) ? (p.get("state") ?? "").toUpperCase() : "",
    stages: list("stage") as Stage[],
    include: list("include"),
    exclude: list("exclude"),
    minPay: num("minPay", 0, 2000),
    postedWithinHours: num("within", 0, 24 * 365),
    visa: (["open", "yes"].includes(p.get("visa") ?? "") ? p.get("visa") : "") as VisaFilter,
    types: list("type").filter((t) => ["full_time", "part_time", "contract", "internship", "temporary"].includes(t)) as EmploymentType[],
    noClearance: p.get("noClearance") === "1",
    // A hand-typed "8+" arrives as "8 ", trimmed to "8".
    yoe: [...new Set(list("exp").map((s) => (s === "8" ? "8+" : s)).filter(isYoeBucket))],
    yoeStated: p.get("expStated") === "1",
    companies: list("company").map((s) => s.toLowerCase()).filter((s) => COMPANY_SLUG.test(s)).slice(0, 10),
  };
  return {
    filters,
    hidden: list("hidden"),
    sort: (p.get("sort") === "pay" ? "pay" : "new") as ApiSort,
    limit: Math.floor(num("limit", 30, 100)),
    offset: Math.floor(num("offset", 0, 10_000)),
    ids: list("ids").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200),
  };
}
