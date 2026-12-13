import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/server/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // /api/logo stays open: Google fetches company logos named in the job markup.
    rules: { userAgent: "*", allow: ["/", "/api/logo"], disallow: ["/api/", "/status", "/tracker", "/alerts", "/login", "/resume", "/admin", "/ingest", "/no-track"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
