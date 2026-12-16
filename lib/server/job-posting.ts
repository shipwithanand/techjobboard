// Google for Jobs: schema.org JobPosting for one job page.
// https://developers.google.com/search/docs/appearance/structured-data/job-posting
// Only open jobs get this markup; closed jobs drop it (and are noindexed) so Google removes them.
import type { EmploymentType, Job } from "../types";

export interface JobPageExtras {
  description: string;
  responsibilities: string[];
  requirements: string[];
  locations: string[];
  postedAt: Date;
  /** Company website, e.g. "stripe.com". */
  domain: string | null;
  /** Absolute URL of the company's logo (our /api/logo), for the logo Google shows beside the job. */
  logoUrl?: string | null;
}

/** Our logo address for a company website; robots.txt lets crawlers read /api/logo. */
export function logoUrlFor(base: string, domain: string | null | undefined): string | null {
  return domain ? `${base}/api/logo?d=${encodeURIComponent(domain)}` : null;
}

/** "3–5 yrs" / "5+ yrs" -> the minimum years asked for; null when it doesn't say. */
export function minYears(yoe: string): number | null {
  const m = /^(\d+)/.exec(yoe.trim());
  const n = m ? Number(m[1]) : 0;
  return n > 0 && n < 40 ? n : null;
}

const TYPES: Record<EmploymentType, string> = {
  full_time: "FULL_TIME",
  part_time: "PART_TIME",
  contract: "CONTRACTOR",
  internship: "INTERN",
  temporary: "TEMPORARY",
};

const STATE_NAMES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
  louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA",
  washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "district of columbia": "DC", "puerto rico": "PR",
};
const ABBRS = new Set(Object.values(STATE_NAMES));
// Cities ATSs list without a state.
const CITY_STATE: Record<string, string> = {
  "san francisco": "CA", "new york city": "NY", nyc: "NY", "new york": "NY", seattle: "WA", austin: "TX", boston: "MA", chicago: "IL",
  "los angeles": "CA", denver: "CO", atlanta: "GA", "washington dc": "DC", "washington, d.c.": "DC", "palo alto": "CA",
  "mountain view": "CA", "san jose": "CA", "san diego": "CA", miami: "FL", portland: "OR", dallas: "TX", houston: "TX",
  philadelphia: "PA", pittsburgh: "PA", "salt lake city": "UT", phoenix: "AZ", nashville: "TN", minneapolis: "MN", raleigh: "NC",
};
const NOT_PLACE = /^(remote|hybrid|on-?site|in[- ]office|united states|usa|us|u\.s\.a?\.?|anywhere|north america|americas)$/i;

export type Place = { city: string | null; state: string | null };

/** "Austin, TX" | "New York, New York, United States" | "Seattle" -> city + state code; null when we can't place it in a US state. */
export function parsePlace(loc: string): Place | null {
  const parts = loc
    .replace(/\((.*?)\)/g, ",$1,")
    .split(/[,;|/]| - /)
    .map((p) => p.trim())
    .filter((p) => p && !NOT_PLACE.test(p));
  if (!parts.length) return null;
  const stateOf = (p: string) => (ABBRS.has(p) ? p : STATE_NAMES[p.toLowerCase()] ?? null);
  // The state is usually after the city ("Seattle, Washington"); a lone "California" is a state with no city.
  let si = parts.findIndex((p, i) => i > 0 && stateOf(p));
  if (si < 0 && parts.length === 1 && stateOf(parts[0])) si = 0;
  const city = parts.find((_, i) => i !== si) ?? null;
  const state = si >= 0 ? stateOf(parts[si]) : city ? CITY_STATE[city.toLowerCase()] ?? null : null;
  if (!state) return null;
  const c = city && /^(new york city|nyc)$/i.test(city) ? "New York" : city;
  return { city: c, state };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The full description as simple HTML (Google wants HTML in `description`). */
export function descriptionHtml(job: Job, x: JobPageExtras): string {
  const out: string[] = [];
  const paras = x.description.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (paras.length) out.push(...paras.map((p) => `<p>${esc(p)}</p>`));
  else {
    if (x.responsibilities.length) out.push("<p>Responsibilities:</p>", `<ul>${x.responsibilities.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`);
    if (x.requirements.length) out.push("<p>Requirements:</p>", `<ul>${x.requirements.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`);
    if (!out.length) out.push(`<p>${esc(`${job.title} at ${job.company.name}.`)}</p>`);
  }
  return out.join("");
}

/** How far ahead validThrough points. Job pages render on every visit and a closed job loses its markup
 * (and Google is told through the Indexing API), so this only tells Google "still open" for jobs we keep checking. */
const VALID_DAYS = 30;

export function jobPostingJsonLd(job: Job, x: JobPageExtras, pageUrl: string, now = new Date()): Record<string, unknown> {
  const places = x.locations.map(parsePlace).filter((p): p is Place => !!p);
  const seen = new Set<string>();
  const unique = places.filter((p) => {
    const k = `${p.city}|${p.state}`;
    return !seen.has(k) && !!seen.add(k);
  });
  const remote = job.setting === "Remote";
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: job.title,
    description: descriptionHtml(job, x),
    datePosted: x.postedAt.toISOString(),
    validThrough: new Date(now.getTime() + VALID_DAYS * 86_400_000).toISOString(),
    // Most postings that don't say are full-time; the site's job-type filter assumes the same.
    employmentType: TYPES[job.employmentType ?? "full_time"],
    hiringOrganization: {
      "@type": "Organization",
      name: job.company.name,
      ...(x.domain ? { sameAs: `https://${x.domain}` } : {}),
      ...(x.logoUrl ? { logo: x.logoUrl } : {}),
    },
    identifier: { "@type": "PropertyValue", name: job.company.name, value: String(job.id) },
    // The Apply button sends people on to the employer's own form, so applying isn't "direct" in
    // Google's sense (no extra steps on our site). Saying true here would be wrong.
    directApply: false,
    url: pageUrl,
  };
  if (unique.length) {
    ld.jobLocation = unique.slice(0, 10).map((p) => ({
      "@type": "Place",
      address: { "@type": "PostalAddress", ...(p.city ? { addressLocality: p.city } : {}), addressRegion: p.state, addressCountry: "US" },
    }));
  } else if (!remote) {
    // An office job whose place we couldn't read: every job here is in the US, so say that much.
    // (Marking it remote, as before, would tell Google a falsehood and can get the listing dropped.)
    ld.jobLocation = { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "US" } };
  }
  if (remote) {
    // Google: TELECOMMUTE only for fully remote jobs, with where applicants may live.
    ld.jobLocationType = "TELECOMMUTE";
    ld.applicantLocationRequirements = { "@type": "Country", name: "USA" };
  }
  const years = minYears(job.yoe ?? "");
  if (years) {
    ld.experienceRequirements = { "@type": "OccupationalExperienceRequirements", monthsOfExperience: years * 12 };
  }
  if (job.pay) {
    ld.baseSalary = {
      "@type": "MonetaryAmount",
      currency: "USD",
      value:
        job.pay[0] === job.pay[1]
          ? { "@type": "QuantitativeValue", value: job.pay[0] * 1000, unitText: "YEAR" }
          : { "@type": "QuantitativeValue", minValue: job.pay[0] * 1000, maxValue: job.pay[1] * 1000, unitText: "YEAR" },
    };
  }
  return ld;
}

/** schema.org BreadcrumbList from [name, absolute url] pairs, top level first. */
export function breadcrumbJsonLd(items: [string, string][]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  };
}
