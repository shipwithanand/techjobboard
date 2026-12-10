import { type NextRequest } from "next/server";

// GET /api/logo?d=stripe.com -> the company's icon, through our domain so visitors'
// browsers don't call third parties. Cached at Vercel's edge for 30 days.
// 404 when no icon is found; the page then shows the company's first letter.
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MONTH = 30 * 24 * 3600;

const sources = (d: string) => [
  `https://www.google.com/s2/favicons?domain=${d}&sz=128`,
  `https://icons.duckduckgo.com/ip3/${d}.ico`,
];

export async function GET(req: NextRequest) {
  const d = (req.nextUrl.searchParams.get("d") ?? "").toLowerCase();
  if (!DOMAIN.test(d) || d.length > 100) return new Response(null, { status: 400 });
  for (const url of sources(d)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "follow" });
      const type = res.headers.get("content-type") ?? "";
      // Google answers 404 with a generic globe when it has nothing: skip that.
      if (!res.ok || !type.startsWith("image/")) continue;
      const body = await res.arrayBuffer();
      if (body.byteLength < 100) continue;
      return new Response(body, {
        headers: { "content-type": type, "cache-control": `public, max-age=86400, s-maxage=${MONTH}, stale-while-revalidate=${MONTH}` },
      });
    } catch {
      /* try the next source */
    }
  }
  return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=86400, s-maxage=604800" } });
}
