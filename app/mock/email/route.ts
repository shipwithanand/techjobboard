// DESIGN MOCKUP: the confirm email for alerts without an account.
const C = { bg: "#fff7ec", ink: "#1d1a2b", mute: "#6c6782", sun: "#ffd43b", pink: "#ff5d8f", mint: "#d3f9d8", lil: "#f1ecff", lilink: "#5b3fd1" };
const FONT = "Nunito, 'Segoe UI', Helvetica, Arial, sans-serif";
export function GET() {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900&display=swap" rel="stylesheet"></head>
<body style="margin:0;background-color:${C.bg};font-family:${FONT};color:${C.ink}">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg}"><tr><td align="center" style="padding:20px 12px 36px">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 2px 14px;font-size:21px;font-weight:900"><span style="background-color:${C.sun};border-radius:6px;padding:0 5px">tech</span>jobboard</td></tr>
<tr><td style="background-color:#fff;border:2px solid ${C.ink};border-bottom-width:5px;border-radius:18px;padding:22px 22px 20px">
<div style="font-size:24px;line-height:29px;font-weight:900">Confirm your job alert</div>
<div style="font-size:15px;line-height:22px;font-weight:700;color:${C.mute};margin-top:6px">Someone (hopefully you) asked us to email new jobs to this address. Tap below to turn it on.</div>
<div style="background-color:#fff3bf;border:2px solid ${C.ink};border-radius:14px;padding:12px 14px;margin:18px 0">
<div style="font-size:12px;font-weight:800;color:${C.mute};text-transform:uppercase;letter-spacing:.06em">🔔 Your alert</div>
<div style="font-size:18px;font-weight:900;line-height:23px">"backend" · Remote</div>
<div style="font-size:13px;color:${C.mute};font-weight:700">Daily email · 4 jobs right now</div></div>
<a href="#" style="display:block;text-align:center;background-color:${C.pink};color:#fff;border:2px solid ${C.ink};border-bottom-width:5px;border-radius:999px;padding:13px 18px;font-weight:900;font-size:16px;text-decoration:none">Yes, send me these jobs</a>
<div style="font-size:13px;line-height:19px;color:${C.mute};font-weight:700;margin-top:14px;text-align:center">This link works for 24 hours. No account or password needed.</div>
</td></tr>
<tr><td style="padding:20px 6px 0;font-size:12px;line-height:18px;color:${C.mute};text-align:center;font-weight:700">
Didn't ask for this? Just ignore it. We won't email you again.<br>TechJobBoard · free tech jobs straight from the company</td></tr>
</table></td></tr></table></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
