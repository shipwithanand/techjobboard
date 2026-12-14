import type { MetadataRoute } from "next";
import { BLOCKED_BOTS } from "@/lib/blocked-bots";
import { siteUrl } from "@/lib/server/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // SEO-tool and data-mining crawlers: no job seekers, lots of function CPU (lib/blocked-bots.ts).
      { userAgent: [...BLOCKED_BOTS], disallow: "/" },
      // /api/logo stays open: Google fetches company logos named in the job markup.
      { userAgent: "*", allow: ["/", "/api/logo"], disallow: ["/api/", "/status", "/tracker", "/alerts", "/login", "/resume", "/admin", "/ingest", "/no-track"] },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
