import Link from "next/link";
import { emptyFilters } from "@/lib/filters";
import { searchHref } from "@/lib/search-url";
import type { Company } from "@/lib/types";
import { CONTACT_EMAIL } from "@/lib/contact";
import { CompanyLogo } from "./CompanyLogo";

export interface ProofCompany { slug: string; name: string; color: string; domain: string | null; open: number }
import type { Quote } from "@/lib/quotes";
export type { Quote };

/** "12 min ago" from an ISO time; null when unknown. */
function minsAgo(iso: string | null): string | null {
  if (!iso) return null;
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : null;
}

/**
 * Real proof only: live counts from the database, logos of companies we actually list, and quotes
 * from real users who said yes (the quotes block stays hidden until there are 3).
 */
export function ProofBand({ newToday, companies, lastRunAt, top, quotes }: {
  newToday: number; companies: number; lastRunAt: string | null; top: ProofCompany[]; quotes: Quote[];
}) {
  const checked = minsAgo(lastRunAt);
  const more = Math.max(0, companies - top.length);
  return (
    <section className="proof" aria-label="Why people trust these jobs">
      <div className="proof-live">
        <span className="proof-dot" aria-hidden="true" />
        <span>
          {newToday > 0 && (<><Link href={searchHref({ ...emptyFilters(), postedWithinHours: 24 })}><b>{newToday.toLocaleString()}</b> new jobs today</Link>
          <span className="sep">·</span></>)}
          <b>{companies.toLocaleString()}</b> companies hiring
          {checked && (<><span className="sep">·</span>Last checked <b>{checked}</b></>)}
        </span>
      </div>

      <div className="proof-logos">
        <span className="c">Straight from the careers pages of</span>
        <ul>
          {top.map((c) => (
            <li key={c.slug}>
              <Link href={`/companies/${c.slug}`} title={`${c.open} open jobs at ${c.name}`}>
                <CompanyLogo company={{ id: c.slug, name: c.name, color: c.color, domain: c.domain } as Company} />
                <span>{c.name}</span>
              </Link>
            </li>
          ))}
          {more > 0 && <li className="proof-more"><Link href="/companies">+ {more.toLocaleString()} more</Link></li>}
        </ul>
      </div>

      {quotes.length >= 3 ? (
        <div className="proof-quotes">
          {quotes.slice(0, 3).map((q) => (
            <figure key={q.name}>
              <blockquote>“{q.text}”</blockquote>
              <figcaption><b>{q.name}</b> · {q.role}</figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      <p className="proof-ask c">Found a job or an interview here? <a href={`mailto:${CONTACT_EMAIL}?subject=I%20found%20a%20job%20on%20techjobboard`}>Tell us your story</a></p>
    </section>
  );
}
