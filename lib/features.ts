// Feature flags. Flip a flag to true to bring a feature back; its code is kept.
export const FEATURES = {
  /** Resume upload, match %, Top matches, Best match sort, 70%+ chip and the /resume page. */
  resumeMatch: false,
  /**
   * "Open 5 days · still live, checked 40 min ago · reposted twice" on job cards, list rows and job pages.
   * Turn on here, or set NEXT_PUBLIC_TRUST_LINE=1 in Vercel (Production or Preview) and redeploy.
   */
  trustLine: process.env.NEXT_PUBLIC_TRUST_LINE === "1" || false,
} as const;
