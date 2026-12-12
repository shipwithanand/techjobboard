import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/server/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/status", "/tracker", "/alerts", "/login", "/resume", "/admin", "/ingest", "/no-track"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
