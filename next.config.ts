import type { NextConfig } from "next";
import { BLOCKED_BOTS_UA } from "./lib/blocked-bots";

// PostHog's addresses (US cloud by default). The browser talks to /ingest on our own domain and
// we forward it, so privacy extensions that block posthog.com don't drop most tech users' events.
const posthogHost = (process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
const posthogAssets = posthogHost.replace("://us.i.", "://us-assets.i.").replace("://eu.i.", "://eu-assets.i.");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // PostHog's API paths end in a slash; don't redirect them.
  skipTrailingSlashRedirect: true,
  // "Tailor my resume" edits PDFs with MuPDF (WebAssembly; loads its .wasm file itself) and draws
  // new words in the free fonts under assets/fonts.
  serverExternalPackages: ["mupdf"],
  outputFileTracingIncludes: {
    "/api/tailor": ["./assets/fonts/*.ttf"],
    "/api/tailor/pdf": ["./assets/fonts/*.ttf"],
  },
  // SEO-tool crawlers (lib/blocked-bots.ts) are sent to robots.txt by Vercel's edge router, so
  // their visits cost no function time. robots.txt itself stays reachable so they can read it.
  async redirects() {
    return [
      {
        source: "/:path((?!robots\\.txt$).*)",
        has: [{ type: "header", key: "user-agent", value: BLOCKED_BOTS_UA }],
        destination: "/robots.txt",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/ingest/static/:path*", destination: `${posthogAssets}/static/:path*` },
      { source: "/ingest/array/:path*", destination: `${posthogAssets}/array/:path*` },
      { source: "/ingest/:path*", destination: `${posthogHost}/:path*` },
    ];
  },
};

export default nextConfig;
