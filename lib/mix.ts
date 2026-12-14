// Newest-first results, but companies take turns within each day.
// A company that posts 10 jobs at once (or a board that only gives a date, like Amazon's)
// would otherwise fill the top of the list. Within one UTC day we show every company's
// newest job first, then every company's 2nd, and so on. Days stay newest first.
// The SQL in lib/server/jobs.ts does the same thing; this copy is for the sample data and tests.

const DAY = 86_400_000;

export function mixCompanies<T>(items: T[], companyOf: (t: T) => string, postedAt: (t: T) => number): T[] {
  const sorted = [...items].sort((a, b) => postedAt(b) - postedAt(a));
  const turn = new Map<T, number>();
  const seen = new Map<string, number>();
  for (const t of sorted) {
    const k = `${Math.floor(postedAt(t) / DAY)}|${companyOf(t)}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    turn.set(t, n);
  }
  const day = (t: T) => Math.floor(postedAt(t) / DAY);
  return sorted.sort((a, b) => day(b) - day(a) || turn.get(a)! - turn.get(b)! || postedAt(b) - postedAt(a));
}

/** For short lists (landing pages): one job per company + title, newest first, companies taking turns. */
export function landingList<T>(items: T[], companyOf: (t: T) => string, titleOf: (t: T) => string, postedAt: (t: T) => number): T[] {
  const seen = new Set<string>();
  const one = [...items]
    .sort((a, b) => postedAt(b) - postedAt(a))
    .filter((t) => {
      const k = `${companyOf(t)}|${titleOf(t).toLowerCase().trim()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return mixCompanies(one, companyOf, postedAt);
}
