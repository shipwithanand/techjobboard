import { fetchJobvite, listJobvite, jobviteName } from "../lib/server/ats/jobvite.ts";
for (const b of ["egnyte", "src-inc", "neogenomics", "iboss", "payscale", "parts-town", "ninjaone"]) {
  const t0 = Date.now();
  try {
    const l = await listJobvite(b);
    const p = await fetchJobvite(b, {});
    console.log("OK", b, "listed", l.items.length, "total", l.total, "kept", p.length, "name", await jobviteName(b), `${Date.now() - t0} ms`);
    for (const x of p.slice(0, 4)) console.log("   ", x.title, "|", x.locations.join(" / "), "|", x.department, "|", x.postedAt?.toISOString().slice(0, 10), "|", x.html.length);
  } catch (e) { console.log("ERR", b, String(e), `${Date.now() - t0} ms`); }
}
