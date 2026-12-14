import type { NextConfig } from "next";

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
  async rewrites() {
    return [
      { source: "/ingest/static/:path*", destination: `${posthogAssets}/static/:path*` },
      { source: "/ingest/array/:path*", destination: `${posthogAssets}/array/:path*` },
      { source: "/ingest/:path*", destination: `${posthogHost}/:path*` },
    ];
  },
};

export default nextConfig;
