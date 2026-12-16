import assert from "node:assert/strict";
import { test } from "node:test";
import { mapWorkday, parseRobots, parseWorkdayBoard, postedOnDate, robotsAllows, usFacet, workdayJobId } from "../lib/server/ats/workday";
import { boardFromUrl, fromCsv } from "../lib/server/discovery";
import { normalize } from "../lib/server/normalize";

test("Workday board names", () => {
  assert.deepEqual(parseWorkdayBoard("nvidia.wd5/NVIDIAExternalCareerSite"), { tenant: "nvidia", shard: "wd5", site: "NVIDIAExternalCareerSite" });
  assert.equal(parseWorkdayBoard("nvidia/External"), null);
  assert.equal(parseWorkdayBoard("stripe"), null);
  assert.deepEqual(boardFromUrl("https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Senior-Engineer_JR1"), { ats: "workday", board: "nvidia.wd5/NVIDIAExternalCareerSite" });
  assert.deepEqual(boardFromUrl("https://paypal.wd1.myworkdayjobs.com/jobs"), { ats: "workday", board: "paypal.wd1/jobs" });
  assert.equal(boardFromUrl("https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/x/jobs"), null);
  assert.equal(boardFromUrl("https://nvidia.wd5.myworkdayjobs.com/"), null);
  assert.deepEqual(fromCsv("ats,board,name\nworkday,intel.wd1/External,Intel\nworkday,bad,Bad\n"), [{ ats: "workday", board: "intel.wd1/External", name: "Intel" }]);
});

test("Workday job ids", () => {
  assert.equal(workdayJobId("/job/US-CA-Santa-Clara/Product-Marketing-Manager_JR2026227"), "JR2026227");
  assert.equal(workdayJobId("/job/US-Oregon-Hillsboro/3DIC-Device-Engineer_JR0289044-1"), "JR0289044-1");
  assert.equal(workdayJobId("/job/Remote/NoReq"), "NoReq");
});

test("Workday robots.txt", () => {
  const nvidia = parseRobots("Sitemap: https://x/NVIDIAExternalCareerSite/siteMap.xml\nUser-agent: *\nAllow: /NVIDIAExternalCareerSite/\nDisallow: /talentcommunity/\nDisallow: /refreshFacet/\n");
  assert.equal(robotsAllows(nvidia, { tenant: "nvidia", shard: "wd5", site: "NVIDIAExternalCareerSite" }), true);
  const tmobile = parseRobots("User-agent: *\nDisallow: /External/\nDisallow: /Alumni/\nDisallow: /refreshFacet/\n");
  assert.equal(robotsAllows(tmobile, { tenant: "tmobile", shard: "wd1", site: "External" }), false);
  assert.equal(robotsAllows(parseRobots("User-agent: *\nDisallow: /\n"), { tenant: "a", shard: "wd1", site: "X" }), false);
  // A group for us wins over "*".
  const ours = parseRobots("User-agent: TechJobBoardBot\nDisallow: /X/\n\nUser-agent: *\nDisallow:\n");
  assert.equal(robotsAllows(ours, { tenant: "a", shard: "wd1", site: "X" }), false);
});

test("Workday US filter", () => {
  // Country list (NVIDIA style).
  assert.deepEqual(
    usFacet([{ facetParameter: "locationMainGroup", values: [{ facetParameter: "locationHierarchy1", descriptor: "Locations", values: [{ descriptor: "India", id: "in" }, { descriptor: "United States", id: "us" }] }] }]),
    { locationHierarchy1: ["us"] },
  );
  // City list only (Intel style).
  assert.deepEqual(
    usFacet([{ facetParameter: "locationMainGroup", values: [{ facetParameter: "locations", values: [{ descriptor: "US, Texas, Austin", id: "a" }, { descriptor: "India, Bangalore", id: "b" }, { descriptor: "US, Oregon, Hillsboro", id: "c" }] }] }]),
    { locations: ["a", "c"] },
  );
  // Cisco / Capital One / PayPal styles.
  assert.deepEqual(
    usFacet([{ facetParameter: "locationMainGroup", values: [{ facetParameter: "locations", values: [
      { descriptor: "Allen, Texas, US", id: "1" }, { descriptor: "Albany, NY", id: "2" }, { descriptor: "US, New Mexico, Albuquerque", id: "7" }, { descriptor: "Arizona, United States of America (Virtual)", id: "3" },
      { descriptor: "Adelaide, Australia", id: "4" }, { descriptor: "San Jose, Costa Rica", id: "5" }, { descriptor: "Brandenburg, Germany (Virtual)", id: "6" },
    ] }] }]),
    { locations: ["1", "2", "7", "3"] },
  );
  assert.equal(usFacet([{ facetParameter: "jobFamilyGroup", values: [{ descriptor: "Engineering", id: "e" }] }]), null);
});

test("Workday posted dates", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  assert.equal(postedOnDate("Posted Today", now)?.toISOString(), now.toISOString());
  assert.equal(postedOnDate("Posted Yesterday", now)?.toISOString(), "2026-12-09T12:00:00.000Z");
  assert.equal(postedOnDate("Posted 30+ Days Ago", now)?.toISOString(), "2026-11-10T12:00:00.000Z");
  assert.equal(postedOnDate("Reposted", now), null);
});

test("Workday postings", () => {
  const b = parseWorkdayBoard("micron.wd1/External")!;
  const p = mapWorkday(
    {
      jobPostingInfo: {
        title: "Senior Software Engineer",
        jobDescription: "<p>Build firmware tools in Python and C++.</p><p>Pay range: $150,000 - $200,000</p>",
        location: "Boise, ID - Main Site",
        additionalLocations: ["San Jose, CA"],
        startDate: "2026-12-08",
        timeType: "Full time",
        externalUrl: "https://micron.wd1.myworkdayjobs.com/External/job/Boise-ID---Main-Site/Senior-Software-Engineer_JR1",
        jobRequisitionLocation: { country: { alpha2Code: "US" } },
      },
    },
    { title: "Senior Software Engineer", externalPath: "/job/Boise-ID---Main-Site/Senior-Software-Engineer_JR1", locationsText: "2 Locations" },
    b,
  );
  assert.equal(p.atsJobId, "JR1");
  assert.deepEqual(p.locations, ["Boise, ID - Main Site", "San Jose, CA"]);
  assert.equal(p.postingUrl, "https://micron.wd1.myworkdayjobs.com/External/job/Boise-ID---Main-Site/Senior-Software-Engineer_JR1");
  assert.equal(p.applyUrl, `${p.postingUrl}/apply`);
  assert.equal(p.postedAt?.toISOString().slice(0, 10), "2026-12-08");
  const j = normalize(p, "micron", new Date("2026-12-10"));
  assert.ok(j);
  assert.equal(j.employmentType, "full_time");
  assert.deepEqual([j.payMin, j.payMax], [150, 200]);
  // A US site with no state in its name gets the country added, so the US filter keeps it.
  const q = mapWorkday({ jobPostingInfo: { title: "Data Engineer", location: "Main Campus", country: { descriptor: "United States of America" } } }, { title: "Data Engineer", externalPath: "/job/x/Data-Engineer_R9" }, b);
  assert.deepEqual(q.locations, ["Main Campus, USA"]);
});

test("Workday: a 429 pauses only that site; 3 sites saying 429 pause all Workday; bad list entries are skipped", async () => {
  process.env.WD_RETRY_BASE_MS = "1";
  process.env.WD_TRANSPORT = "fetch";
  const wd = await import("../lib/server/ats/workday");
  wd.resetWorkdayPause();
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  const busy = new Set<string>(["acme.wd1", "b.wd5", "c.wd3"]);
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /refreshFacet/\n");
    assert.equal(new Headers(init?.headers).get("referer"), `${new URL(url).origin}/External`);
    const tenant = new URL(url).host.split(".").slice(0, 2).join(".");
    if (busy.has(tenant)) return new Response("slow down", { status: 429, headers: { "retry-after": "1" } });
    return Response.json({ total: 3, facets: [], jobPostings: [{ title: "Software Engineer", externalPath: "/job/Austin-TX/Software-Engineer_R1" }, { title: "No path" }, { externalPath: "/job/x/y_R3" }] });
  }) as typeof fetch;
  const apiCalls = () => calls.filter((u) => !u.endsWith("robots.txt")).length;
  try {
    await assert.rejects(wd.listWorkday("acme.wd1/External"), /429/);
    assert.equal(wd.workdayPaused(), null, "one busy site doesn't pause every Workday site");
    assert.match(wd.workdayPaused(wd.workdayBoardHost("acme.wd1/External") ?? undefined) ?? "", /429 from acme\.wd1/);
    // The same site is skipped without another request.
    const n = apiCalls();
    await assert.rejects(wd.listWorkday("acme.wd1/External"), /paused/);
    assert.equal(apiCalls(), n, "no request to a paused site");
    // A different site still works.
    const r = await wd.listWorkday("good.wd1/External");
    assert.deepEqual(r.items.map((i) => i.externalPath), ["/job/Austin-TX/Software-Engineer_R1"]);
    // Three different sites saying 429 means it's us: pause all Workday for the run.
    await assert.rejects(wd.listWorkday("b.wd5/External"), /429/);
    await assert.rejects(wd.listWorkday("c.wd3/External"), /429/);
    assert.match(wd.workdayPaused() ?? "", /3 Workday sites said 429/);
    const m = apiCalls();
    await assert.rejects(wd.listWorkday("good.wd1/External"), /paused/);
    assert.equal(apiCalls(), m, "no Workday request while all paused");
    wd.resetWorkdayPause();
    assert.equal(wd.workdayPaused(), null);
  } finally {
    globalThis.fetch = realFetch;
    wd.resetWorkdayPause();
  }
});

test("Workday requests go through curl: status, headers, body and the request body round-trip", async () => {
  const { createServer } = await import("node:http");
  const wd = await import("../lib/server/ats/workday");
  const seen: { method?: string; ua?: string; body?: string }[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method, ua: req.headers["user-agent"], body });
      if (req.url === "/busy") {
        res.writeHead(429, { "retry-after": "7", server: "cloudflare" });
        return res.end("slow down");
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ total: 1, text: "Ünïcode \n__line__" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const saved = process.env.WD_TRANSPORT;
  delete process.env.WD_TRANSPORT;
  try {
    const ok = await wd.wdHttp(`http://127.0.0.1:${port}/jobs`, { method: "POST", headers: { "user-agent": "TechJobBoardBot/1.0", "content-type": "application/json" }, body: '{"limit":20}', timeoutMs: 5000 });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { total: 1, text: "Ünïcode \n__line__" });
    assert.deepEqual(seen[0], { method: "POST", ua: "TechJobBoardBot/1.0", body: '{"limit":20}' });
    const busy = await wd.wdHttp(`http://127.0.0.1:${port}/busy`, { headers: {}, timeoutMs: 5000 });
    assert.equal(busy.status, 429);
    assert.equal(busy.headers.get("retry-after"), "7");
    assert.equal(busy.headers.get("server"), "cloudflare");
  } finally {
    if (saved != null) process.env.WD_TRANSPORT = saved;
    server.close();
  }
});

test("Workday: a reader out of time (stopAt) stops paging and reading details, and keeps held jobs open", async () => {
  process.env.WD_RETRY_BASE_MS = "1";
  process.env.WD_TRANSPORT = "fetch";
  const wd = await import("../lib/server/ats/workday");
  wd.resetWorkdayPause();
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  const page = (offset: number) =>
    Array.from({ length: 20 }, (_, i) => ({ title: "Software Engineer", locationsText: "Austin, TX", externalPath: `/job/Austin-TX/Software-Engineer_R${offset + i}` }));
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow:\n");
    if (url.endsWith("/jobs")) {
      const offset = JSON.parse(String(init?.body)).offset as number;
      return Response.json({ total: 100, facets: [], jobPostings: page(offset) });
    }
    return Response.json({ jobPostingInfo: { title: "Software Engineer", location: "Austin, TX" } });
  }) as typeof fetch;
  try {
    const held = new Set(["R999"]);
    const out = await wd.fetchWorkday("slow.wd1/External", { known: held, stopAt: Date.now() - 1 });
    const listCalls = calls.filter((u) => u.endsWith("/jobs")).length;
    assert.ok(listCalls <= 2, `stopped paging (${listCalls} list calls)`);
    assert.equal(calls.filter((u) => u.includes("/job/")).length, 0, "no detail reads after stopAt");
    // The list was cut short, so the held job we didn't see is kept open (unchanged), not closed.
    assert.ok(out.some((p) => p.atsJobId === "R999" && p.unchanged));
  } finally {
    globalThis.fetch = realFetch;
    wd.resetWorkdayPause();
  }
});
