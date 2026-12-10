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
