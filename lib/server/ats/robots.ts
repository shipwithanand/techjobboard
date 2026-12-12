// robots.txt with Allow lines, matched the way Google documents it: the longest matching
// rule wins, and Allow wins a tie. Some career sites (Eightfold) say "Disallow: /" and then
// "Allow: /api/pcsx", so Disallow lines alone are not enough.
import { UA } from "./types";

export interface RobotsRule {
  allow: boolean;
  path: string;
}

/** The rules for our bot: its own group if there is one, else the "*" group. */
export function parseRobotsRules(text: string, agent = "techjobboardbot"): RobotsRule[] {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur || !val) continue;
    if (key === "disallow") cur.rules.push({ allow: false, path: val });
    if (key === "allow") cur.rules.push({ allow: true, path: val });
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return use.flatMap((g) => g.rules);
}

function ruleMatches(rule: string, path: string): boolean {
  const anchored = rule.endsWith("$");
  const body = anchored ? rule.slice(0, -1) : rule;
  const rx = new RegExp(`^${body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return rx.test(path);
}

/** May our bot read this path (with its query string)? No rules = yes. */
export function robotsAllowsPath(rules: RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const r of rules) {
    if (!ruleMatches(r.path, path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

const cache = new Map<string, Promise<RobotsRule[]>>();

/** robots.txt rules for a host, read once per process. A missing or unreadable file = no rules. */
export function robotsRulesFor(origin: string): Promise<RobotsRule[]> {
  let p = cache.get(origin);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
        return res.ok ? parseRobotsRules(await res.text()) : [];
      } catch {
        return [];
      }
    })();
    cache.set(origin, p);
  }
  return p;
}
