// Feature flags. Flip a flag to true to bring a feature back; its code is kept.

/**
 * AI job matching for signed-in users: onboarding (resume + 3 short screens), match % on every
 * job, a "For you" page with top matches, "Why do I fit?" on job pages, and a daily top-10 email.
 * OFF unless NEXT_PUBLIC_AI_MATCH=1 is set in Vercel (and the site is redeployed).
 * The AI that reads each job runs in GitHub Actions only when the repository variable
 * AI_READ_JOBS=1 and the ANTHROPIC_API_KEY secret are set. See README "AI matching".
 */
const aiMatch = process.env.NEXT_PUBLIC_AI_MATCH === "1";

export const FEATURES = {
  aiMatch,
  /** Match %, Top matches, Best match sort, 70%+ chip and the /profile page. On with aiMatch. */
  resumeMatch: aiMatch,
  /**
   * "Open 5 days · still live, checked 40 min ago · reposted twice" on job cards, list rows and job pages.
   * Turn on here, or set NEXT_PUBLIC_TRUST_LINE=1 in Vercel (Production or Preview) and redeploy.
   */
  trustLine: process.env.NEXT_PUBLIC_TRUST_LINE === "1" || false,
} as const;
