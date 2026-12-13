import { INDEXNOW_KEY } from "@/lib/indexnow";

// GET /indexnow.txt -> our IndexNow key, so Bing and others accept our "these pages changed" pings.
export const dynamic = "force-static";

export function GET() {
  return new Response(INDEXNOW_KEY, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
