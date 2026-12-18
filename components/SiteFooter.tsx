import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/contact";
import { CITIES, landingPath, landingTitle, parseLanding, SUBJECTS } from "@/lib/landing";
import { searchHref } from "@/lib/search-url";
import { emptyFilters } from "@/lib/filters";

// The footer on every page: who we are, the main links, and chips to the biggest landing pages
// (lib/landing.ts). The chips are a fixed list of searches that always have plenty of jobs, so
// the footer needs no database and every page links into the landing pages.
const ROLE_SLUGS = ["software-engineer", "machine-learning-engineer", "backend-engineer", "frontend-engineer", "full-stack-engineer", "devops-sre", "data-engineer", "security-engineer"];
const SKILL_SLUGS = ["python", "java", "typescript", "react", "golang", "aws", "kubernetes", "cpp"];
const CITY_SLUGS = ["san-francisco-ca", "new-york-ny", "seattle-wa", "austin-tx", "boston-ma", "los-angeles-ca", "chicago-il", "washington-dc"];

const page = (slug: string) => {
  const l = parseLanding(slug);
  if (!l) throw new Error(`Unknown landing page in footer: ${slug}`);
  return l;
};
const subject = (slug: string) => SUBJECTS.find((s) => s.slug === slug)!;
const city = (slug: string) => CITIES.find((c) => c.slug === slug)!;

const ROWS: { title: string; links: { href: string; label: string }[]; more?: { href: string; label: string } }[] = [
  {
    title: "Jobs by role",
    links: ROLE_SLUGS.map((s) => page(`${s}-jobs`)).map((l) => ({ href: landingPath(l), label: landingTitle(l) })),
    more: { href: "/tech-jobs", label: "More roles" },
  },
  {
    title: "Remote jobs",
    links: ["tech", ...ROLE_SLUGS.slice(0, 7)].map((s) => page(`remote-${s}-jobs`)).map((l) => ({ href: landingPath(l), label: landingTitle(l) })),
    more: { href: "/remote-tech-jobs", label: "More remote jobs" },
  },
  {
    title: "Jobs by city",
    links: CITY_SLUGS.map((c) => ({ href: landingPath({ subject: subject("tech"), remote: false, city: city(c) }), label: `Jobs in ${city(c).name}` })),
    more: { href: "/tech-jobs", label: "More cities" },
  },
  {
    title: "Jobs by level",
    links: ["senior-software-engineer", "entry-level-software-engineer", "intern-software-engineer", "staff-software-engineer", "senior-machine-learning-engineer", "senior-backend-engineer", "remote-senior-tech", "entry-level-tech"]
      .map((s) => page(`${s}-jobs`))
      .map((l) => ({ href: landingPath(l), label: landingTitle(l) })),
    more: { href: "/tech-jobs", label: "More levels" },
  },
  {
    title: "Jobs by skill",
    links: SKILL_SLUGS.map((s) => page(`${s}-jobs`)).map((l) => ({ href: landingPath(l), label: landingTitle(l) })),
    more: { href: "/tech-jobs", label: "More skills" },
  },
];

const COLUMNS: { title: string; links: { href: string; label: string; external?: boolean }[] }[] = [
  {
    title: "Find jobs",
    links: [
      { href: "/search", label: "Search all jobs" },
      { href: searchHref({ ...emptyFilters(), postedWithinHours: 24 }), label: "Posted today" },
      { href: "/remote-tech-jobs", label: "Remote software and tech jobs" },
      { href: "/tech-jobs", label: "Browse by role, skill and city" },
      { href: "/companies", label: "Companies hiring" },
    ],
  },
  {
    title: "Your search",
    links: [
      { href: "/alerts", label: "Job alerts by email" },
      { href: "/tracker", label: "Application tracker" },
      { href: "/login", label: "Sign in or sign up" },
    ],
  },
  {
    title: "TechJobBoard",
    links: [{ href: `mailto:${CONTACT_EMAIL}`, label: "Contact us", external: true }],
  },
];

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-top">
          <div className="foot-brand">
            <Link href="/" className="logo" aria-label="TechJobBoard home"><span>tech</span>jobboard</Link>
            <p>
              Free tech job search for the US. Every job is posted by the employer itself and checked to be still open,
              so you see real roles. No recruiters, no reposts, no sign-up to browse.
            </p>
            <a className="foot-mail" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </div>
          {COLUMNS.map((c) => (
            <nav key={c.title} className="foot-col" aria-label={c.title}>
              <h2>{c.title}</h2>
              <ul>
                {c.links.map((x) => (
                  <li key={x.href}>{x.external ? <a href={x.href}>{x.label}</a> : <Link href={x.href} prefetch={false}>{x.label}</Link>}</li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="foot-browse">
          <h2>Browse software and tech jobs by role, level, skill and location</h2>
          {ROWS.map((r) => (
            <div key={r.title} className="foot-row">
              <h3>{r.title}</h3>
              <div className="foot-chips">
                {r.links.map((x) => <Link key={x.href} href={x.href} prefetch={false}>{x.label}</Link>)}
                {r.more && <Link href={r.more.href} prefetch={false} className="more">{r.more.label} →</Link>}
              </div>
            </div>
          ))}
        </div>

        <div className="foot-bottom">
          <span>© {new Date().getFullYear()} TechJobBoard</span>
          <span>Free for job seekers. Always.</span>
        </div>
      </div>
    </footer>
  );
}
