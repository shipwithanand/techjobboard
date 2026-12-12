import { NextResponse, type NextRequest } from "next/server";
import { stopMatchEmails } from "@/lib/server/match-emails";

export const dynamic = "force-dynamic";

const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · TechJobBoard</title></head>
<body style="margin:0;background:#fff7ec;font-family:Nunito,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1b2e"><div style="max-width:440px;margin:60px auto;padding:28px;background:#fff;border:2px solid #1d1b2e;border-radius:16px">
<p style="margin:0 0 14px;font-size:20px;font-weight:900"><span style="background:#ffd84d;padding:0 4px;border-radius:4px">tech</span>jobboard</p>${body}</div></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

/**
 * Stops the daily top-matches email. Mail apps POST here for one-click unsubscribe (RFC 8058);
 * the email's own link opens the GET page, which asks for one tap so link scanners can't turn it off.
 */
export async function POST(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ok = await stopMatchEmails(sp.get("u") ?? "", sp.get("t") ?? "");
  if (!ok) return NextResponse.json({ error: "bad link" }, { status: 400 });
  if (req.headers.get("content-type")?.includes("form")) {
    return page("Stopped", `<p style="font-size:16px;line-height:1.5;margin:0 0 12px"><b>Done.</b> We won't send your daily top matches any more.</p><p style="margin:0;font-size:14px;color:#5b5870">Turn them back on any time on <a href="/profile" style="color:#1d1b2e;font-weight:800">your profile</a>.</p>`);
  }
  return NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) {
  const action = `${req.nextUrl.pathname}${req.nextUrl.search}`.replace(/"/g, "&quot;");
  return page(
    "Stop daily matches",
    `<p style="font-size:16px;line-height:1.5;margin:0 0 18px">Stop the email with your top job matches every morning?</p>
<form method="post" action="${action}"><button style="background:#1d1b2e;color:#fff;border:0;font:inherit;font-weight:800;padding:12px 22px;border-radius:999px;cursor:pointer">Stop these emails</button></form>`,
  );
}
