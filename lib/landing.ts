// Landing pages for common searches: "remote React jobs", "backend engineer jobs in Austin, TX".
// Address: /[remote-][<level>-]<subject>-jobs[-in-<city>], e.g. /remote-react-jobs, /backend-engineer-jobs-in-seattle-wa,
// /senior-golang-jobs, /remote-entry-level-python-jobs. The subject is all tech jobs, one role family or one skill;
// the level (optional) is intern, entry-level, senior or staff. Pages only go live (sitemap, links,
// indexing) when they have enough open jobs; see MIN_JOBS.
import { emptyFilters } from "./filters";
import { searchHref } from "./search-url";
import type { Filters, Level } from "./types";

/** Fewer open jobs than this: the page is kept out of the sitemap and links, and marked noindex. */
export const MIN_JOBS = 10;

export type Subject =
  | { kind: "all"; slug: "tech"; label: string }
  | { kind: "family"; slug: string; label: string; family: string }
  | { kind: "skill"; slug: string; label: string; skill: string };

export interface City {
  slug: string;
  /** "Austin, TX" */
  label: string;
  /** Short name for sentences and search links: "Austin". */
  name: string;
  /** Postgres regex (case-insensitive, \m \M word edges) matched against each of a job's locations. */
  re: string;
}

export interface LevelPage {
  level: Level;
  slug: string;
  /** Word before the subject: "Senior" Python jobs. Interns read as "Python internships" instead. */
  word: string;
  /** Short name for chips: "Senior", "Internships". */
  short: string;
}

/** Levels people search by. Mid is left out: few people search "mid-level" jobs, and most jobs are mid. */
export const LEVELS: LevelPage[] = [
  { level: "Intern", slug: "intern", word: "Intern", short: "Internships" },
  { level: "New grad", slug: "entry-level", word: "Entry-level", short: "Entry-level" },
  { level: "Senior", slug: "senior", word: "Senior", short: "Senior" },
  { level: "Staff+", slug: "staff", word: "Staff and principal", short: "Staff and principal" },
];

export interface Landing {
  slug: string;
  subject: Subject;
  remote: boolean;
  city: City | null;
  /** Only jobs at this level; null = any level. */
  level: LevelPage | null;
}

type Shape = Pick<Landing, "subject" | "remote" | "city"> & { level?: LevelPage | null };

const FAMILY_PAGES: { family: string; slug: string; label: string }[] = [
  { family: "Software", slug: "software-engineer", label: "Software engineer" },
  { family: "Backend", slug: "backend-engineer", label: "Backend engineer" },
  { family: "Frontend", slug: "frontend-engineer", label: "Frontend engineer" },
  { family: "Full-stack", slug: "full-stack-engineer", label: "Full-stack engineer" },
  { family: "Mobile", slug: "mobile-engineer", label: "Mobile engineer" },
  { family: "ML / AI", slug: "machine-learning-engineer", label: "Machine learning and AI engineer" },
  { family: "Data", slug: "data-engineer", label: "Data engineer and data scientist" },
  { family: "Infra / SRE", slug: "devops-sre", label: "DevOps, SRE and infrastructure" },
  { family: "Security", slug: "security-engineer", label: "Security engineer" },
  { family: "Embedded", slug: "embedded-software-engineer", label: "Embedded software engineer" },
  { family: "QA / Test", slug: "qa-engineer", label: "QA and test engineer" },
  { family: "Eng management", slug: "engineering-manager", label: "Engineering manager" },
];

// Skills people search jobs by. Left out: words too broad or noisy on their own (REST, C, Statistics...).
const SKILL_PAGES: { skill: string; slug: string; label: string }[] = [
  ["Python", "python"], ["Java", "java"], ["Go", "golang", "Go"], ["Rust", "rust"], ["C++", "cpp", "C++"], ["C#", "c-sharp", "C# and .NET"],
  ["TypeScript", "typescript"], ["JavaScript", "javascript"], ["Node.js", "node-js"], ["React", "react"], ["Next.js", "next-js"],
  ["Vue", "vue"], ["Angular", "angular"], ["Kotlin", "kotlin"], ["Swift", "swift"], ["Scala", "scala"], ["Ruby", "ruby", "Ruby on Rails"],
  ["PHP", "php"], ["Flutter", "flutter"], ["React Native", "react-native"], ["Android", "android"],
  ["GraphQL", "graphql"], ["SQL", "sql"], ["Postgres", "postgres", "PostgreSQL"], ["MongoDB", "mongodb"], ["Kafka", "kafka"],
  ["Spark", "spark"], ["Airflow", "airflow"], ["dbt", "dbt"], ["Snowflake", "snowflake"], ["AWS", "aws"], ["GCP", "gcp", "Google Cloud"],
  ["Azure", "azure"], ["Kubernetes", "kubernetes"], ["Docker", "docker"], ["Terraform", "terraform"], ["Linux", "linux"],
  ["PyTorch", "pytorch"], ["TensorFlow", "tensorflow"], ["LLM apps", "llm", "LLM"], ["Distributed systems", "distributed-systems"],
]
  .map(([skill, slug, label]) => ({ skill: skill as string, slug: slug as string, label: (label || skill) as string }));

const c = (slug: string, label: string, name: string, re?: string): City => ({ slug, label, name, re: re ?? `\\m${name}\\M` });
/** US tech hubs. A job counts for a city when any of its locations names it. */
export const CITIES: City[] = [
  c("san-francisco-ca", "San Francisco, CA", "San Francisco"),
  c("new-york-ny", "New York, NY", "New York", "\\m(new york|nyc|manhattan|brooklyn)\\M"),
  c("seattle-wa", "Seattle, WA", "Seattle"),
  c("austin-tx", "Austin, TX", "Austin"),
  c("boston-ma", "Boston, MA", "Boston"),
  c("chicago-il", "Chicago, IL", "Chicago"),
  c("los-angeles-ca", "Los Angeles, CA", "Los Angeles"),
  c("san-jose-ca", "San Jose, CA", "San Jose"),
  c("mountain-view-ca", "Mountain View, CA", "Mountain View"),
  c("palo-alto-ca", "Palo Alto, CA", "Palo Alto"),
  c("sunnyvale-ca", "Sunnyvale, CA", "Sunnyvale"),
  c("santa-clara-ca", "Santa Clara, CA", "Santa Clara"),
  c("menlo-park-ca", "Menlo Park, CA", "Menlo Park"),
  c("san-diego-ca", "San Diego, CA", "San Diego"),
  c("irvine-ca", "Irvine, CA", "Irvine"),
  c("bellevue-wa", "Bellevue, WA", "Bellevue"),
  c("redmond-wa", "Redmond, WA", "Redmond"),
  c("washington-dc", "Washington, DC", "Washington, DC", "(\\mwashington,?\\s*d\\.?c\\M|district of columbia)"),
  c("arlington-va", "Arlington, VA", "Arlington", "\\marlington,?\\s*(va|virginia)\\M"),
  c("reston-va", "Reston, VA", "Reston"),
  c("mclean-va", "McLean, VA", "McLean"),
  c("denver-co", "Denver, CO", "Denver"),
  c("boulder-co", "Boulder, CO", "Boulder"),
  c("atlanta-ga", "Atlanta, GA", "Atlanta"),
  c("dallas-tx", "Dallas, TX", "Dallas"),
  c("houston-tx", "Houston, TX", "Houston"),
  c("miami-fl", "Miami, FL", "Miami"),
  c("philadelphia-pa", "Philadelphia, PA", "Philadelphia"),
  c("pittsburgh-pa", "Pittsburgh, PA", "Pittsburgh"),
  c("baltimore-md", "Baltimore, MD", "Baltimore"),
  c("raleigh-nc", "Raleigh, NC", "Raleigh"),
  c("charlotte-nc", "Charlotte, NC", "Charlotte"),
  c("nashville-tn", "Nashville, TN", "Nashville"),
  c("salt-lake-city-ut", "Salt Lake City, UT", "Salt Lake City"),
  c("phoenix-az", "Phoenix, AZ", "Phoenix"),
  c("minneapolis-mn", "Minneapolis, MN", "Minneapolis"),
  c("detroit-mi", "Detroit, MI", "Detroit"),
  c("columbus-oh", "Columbus, OH", "Columbus"),
  c("portland-or", "Portland, OR", "Portland", "\\mportland,?\\s*(or|oregon)\\M"),
  c("cambridge-ma", "Cambridge, MA", "Cambridge", "\\mcambridge,?\\s*(ma|massachusetts)\\M"),
];

const ALL: Subject = { kind: "all", slug: "tech", label: "Software and tech" };
export const SUBJECTS: Subject[] = [
  ALL,
  ...FAMILY_PAGES.map((f) => ({ kind: "family" as const, ...f })),
  ...SKILL_PAGES.map((s) => ({ kind: "skill" as const, ...s })),
];
const BY_SUBJECT = new Map(SUBJECTS.map((s) => [s.slug, s]));
const BY_CITY = new Map(CITIES.map((x) => [x.slug, x]));

const BY_LEVEL = new Map(LEVELS.map((x) => [x.slug, x]));

export function landingSlug(subject: Subject, remote: boolean, city: City | null, level: LevelPage | null = null): string {
  return `${remote ? "remote-" : ""}${level ? `${level.slug}-` : ""}${subject.slug}-jobs${city ? `-in-${city.slug}` : ""}`;
}

/**
 * Which pages exist. A level goes with any subject anywhere or remote, but in a city only with all
 * tech jobs or a role family ("Senior backend engineer jobs in Austin, TX"): skill + level + city
 * pages would almost all be too thin to show.
 */
const exists = (subject: Subject, remote: boolean, city: City | null, level: LevelPage | null) =>
  !(remote && city) && !(level && city && subject.kind === "skill");

/** The page for an address, or null when the words don't name one. Remote and a city don't mix. */
export function parseLanding(slug: string): Landing | null {
  const m = /^(remote-)?(?:(intern|entry-level|senior|staff)-)?([a-z0-9-]+?)-jobs(?:-in-([a-z0-9-]+))?$/.exec(slug);
  if (!m) return null;
  const subject = BY_SUBJECT.get(m[3]);
  const city = m[4] ? BY_CITY.get(m[4]) ?? null : null;
  const level = m[2] ? BY_LEVEL.get(m[2]) ?? null : null;
  if (!subject || (m[4] && !city) || !exists(subject, !!m[1], city, level)) return null;
  return { slug, subject, remote: !!m[1], city, level };
}

export const landingPath = (l: Shape) => `/${landingSlug(l.subject, l.remote, l.city, l.level ?? null)}`;

/** "Remote React jobs", "Backend engineer jobs in Austin, TX", "Senior Go jobs", "Python internships". */
export function landingTitle(l: Shape): string {
  const noun = l.subject.label;
  // Mid-sentence, "Backend engineer" becomes "backend engineer"; names like React, DevOps or QA keep their case.
  const lower = l.subject.kind !== "skill" && /^[A-Z][a-z-]*$/.test(noun.split(" ")[0]) ? noun.charAt(0).toLowerCase() + noun.slice(1) : noun;
  const level = l.level ?? null;
  let base: string;
  if (level?.level === "Intern") base = l.remote ? `Remote ${lower} internships` : `${noun} internships`;
  else if (level) base = l.remote ? `Remote ${level.word.toLowerCase()} ${lower} jobs` : `${level.word} ${lower} jobs`;
  else base = l.remote ? `Remote ${lower} jobs` : `${noun} jobs`;
  return l.city ? `${base} in ${l.city.label}` : base;
}

/** The search filters a landing page stands for (also what "Email me new jobs" saves as an alert). */
export function landingFilters(l: Shape): Filters {
  const f: Filters = { ...emptyFilters() };
  if (l.subject.kind === "family") f.families = [l.subject.family];
  if (l.subject.kind === "skill") f.include = [l.subject.skill];
  if (l.remote) f.setting = "Remote";
  if (l.city) f.q = l.city.name.replace(/,.*/, "");
  if (l.level) f.level = l.level.level;
  return f;
}

/** The same search on /search, as close as its filters allow (cities become a search word). */
export function landingSearchHref(l: Shape): string {
  return searchHref(landingFilters(l));
}

export const allLandings = (): Landing[] =>
  SUBJECTS.flatMap((s) =>
    [null, ...LEVELS].flatMap((lv) =>
      [
        { remote: false, city: null },
        { remote: true, city: null },
        ...CITIES.map((x) => ({ remote: false, city: x })),
      ]
        .filter((p) => exists(s, p.remote, p.city, lv))
        .map((p) => ({ slug: landingSlug(s, p.remote, p.city, lv), subject: s, remote: p.remote, city: p.city, level: lv })),
    ),
  );
