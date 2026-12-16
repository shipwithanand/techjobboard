import { FEATURES } from "@/lib/features";

/**
 * Home "before / after": what job hunting is like on many job sites vs here.
 * Every line on the right must stay true of the product (no numbers we can't back, no rival names,
 * no hiring-system names). Check it when the collector schedule or filters change.
 */
const ROWS: { before: string; after: string }[] = [
  { before: "The same job reposted by staffing agencies and resellers", after: "Posted by the company itself. Staffing agencies are filtered out" },
  { before: "Ads that stay up for months after the role is filled", after: "Checked 6 times a day, and closed jobs drop off" },
  { before: "Pay hidden until the final interview", after: "Pay shown whenever the company lists it, and you can filter by it" },
  { before: "Sign up, then click through to apply", after: "No sign-up. Apply opens the company's own page" },
];

export function BeforeAfter() {
  return (
    <section className="ba" aria-labelledby="ba-h">
      <h2 id="ba-h">Job hunting, minus the junk</h2>
      <div className="ba-grid">
        <div className="ba-col ba-before">
          <h3>On many job sites</h3>
          <ul>
            {ROWS.map((r) => (
              <li key={r.before}><span className="ba-ic no" aria-hidden="true">✕</span>{r.before}</li>
            ))}
          </ul>
        </div>
        <div className="ba-arrow" aria-hidden="true">→</div>
        <div className="ba-col ba-after">
          <h3>On techjobboard</h3>
          <ul>
            {ROWS.map((r) => (
              <li key={r.after}><span className="ba-ic yes" aria-hidden="true">✓</span>{r.after}</li>
            ))}
          </ul>
          {FEATURES.trustLine && (
            <div className="ba-labels">
              <span className="c">Every job also tells you:</span>
              <span className="ba-tag live"><span className="dot" />Open 3 days · still live, checked 40 min ago</span>
              <span className="ba-tag old">Open 14 weeks · probably evergreen</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
