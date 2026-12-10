// The site's public address, for canonical links, the sitemap and structured data.
// SITE_URL is set in Vercel (and GitHub); Vercel's own production URL is the fallback.
export function siteUrl(): string {
  const raw = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
  return raw.replace(/\/+$/, "");
}
