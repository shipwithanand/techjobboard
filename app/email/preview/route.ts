import { renderDigest, type DigestFrequency } from "@/lib/alert-email";
import { sampleDigest } from "@/lib/alert-email-sample";
import { siteUrl } from "@/lib/server/site";

/** The alert email with made-up jobs, as a page: /email/preview?f=Instant|Weekly. */
export function GET(req: Request) {
  const f = new URL(req.url).searchParams.get("f");
  const freq: DigestFrequency = f === "Instant" || f === "Weekly" ? f : "Daily digest";
  const { html } = renderDigest(sampleDigest(siteUrl(), freq));
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "public, max-age=3600" } });
}
