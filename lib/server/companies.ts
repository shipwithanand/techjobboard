// Starter company registry. Each entry is a public job board on Greenhouse,
// Lever or Ashby. The collector upserts this list into the companies table on
// startup; boards that answer 404 three runs in a row are switched off and
// listed on /status, so a wrong board name is harmless.
//
// To add a company: find its careers page. The board name is in the URL:
//   boards.greenhouse.io/{board} or job-boards.greenhouse.io/{board}
//   jobs.lever.co/{board}            (EU boards: jobs.eu.lever.co/{board} -> "eu:{board}")
//   jobs.ashbyhq.com/{board}
import type { Stage } from "../types";
import type { AtsName } from "./ats/types";

export interface SeedCompany {
  slug: string;
  name: string;
  ats: AtsName;
  board: string;
  stage?: Stage;
  industry?: string;
  /** Hires many hardware engineers: only titles with a clear software signal count as tech. */
  strict?: boolean;
}

/** Website for the logo. Default is "{slug}.com"; these are the exceptions. */
const DOMAINS: Record<string, string> = {
  scaleai: "scale.com", twitch: "twitch.tv", elastic: "elastic.co", grafanalabs: "grafana.com", ro: "ro.co", notion: "notion.so",
  linear: "linear.app", perplexity: "perplexity.ai", runway: "runwayml.com", elevenlabs: "elevenlabs.io", harvey: "harvey.ai",
  hex: "hex.tech", sierra: "sierra.ai", decagon: "decagon.ai", lambda: "lambda.ai", together: "together.ai", character: "character.ai",
  neon: "neon.com", warp: "warp.dev", temporal: "temporal.io", kong: "konghq.com", sentry: "sentry.io", snyk: "snyk.io",
  pinecone: "pinecone.io", baseten: "baseten.co", toast: "toasttab.com", nuro: "nuro.ai", shieldai: "shield.ai",
};
export const seedDomain = (slug: string) => DOMAINS[slug] ?? `${slug}.com`;

const gh = (slug: string, name: string, stage?: Stage, industry?: string, board = slug): SeedCompany => ({ slug, name, ats: "greenhouse", board, stage, industry });
const lv = (slug: string, name: string, stage?: Stage, industry?: string, board = slug): SeedCompany => ({ slug, name, ats: "lever", board, stage, industry });
const ab = (slug: string, name: string, stage?: Stage, industry?: string, board = slug): SeedCompany => ({ slug, name, ats: "ashby", board, stage, industry });

export const SEED_COMPANIES: SeedCompany[] = [
  // Greenhouse
  gh("airbnb", "Airbnb", "Public", "Travel"),
  gh("stripe", "Stripe", "Growth", "Fintech"),
  gh("figma", "Figma", "Public", "Design tools"),
  gh("discord", "Discord", "Growth", "Social"),
  gh("dropbox", "Dropbox", "Public", "Cloud"),
  gh("robinhood", "Robinhood", "Public", "Fintech"),
  gh("coinbase", "Coinbase", "Public", "Crypto"),
  gh("cloudflare", "Cloudflare", "Public", "Cloud"),
  gh("datadog", "Datadog", "Public", "Observability"),
  gh("gitlab", "GitLab", "Public", "Developer tools"),
  gh("instacart", "Instacart", "Public", "Marketplace"),
  gh("lyft", "Lyft", "Public", "Mobility"),
  gh("pinterest", "Pinterest", "Public", "Social"),
  gh("reddit", "Reddit", "Public", "Social"),
  gh("roblox", "Roblox", "Public", "Gaming"),
  gh("asana", "Asana", "Public", "Productivity"),
  gh("airtable", "Airtable", "Growth", "Productivity"),
  gh("brex", "Brex", "Growth", "Fintech"),
  gh("databricks", "Databricks", "Growth", "Data infra"),
  gh("duolingo", "Duolingo", "Public", "Education"),
  gh("elastic", "Elastic", "Public", "Search"),
  gh("fivetran", "Fivetran", "Growth", "Data infra"),
  gh("gusto", "Gusto", "Growth", "HR tech"),
  gh("mongodb", "MongoDB", "Public", "Databases"),
  gh("okta", "Okta", "Public", "Security"),
  gh("samsara", "Samsara", "Public", "IoT"),
  gh("scaleai", "Scale AI", "Growth", "AI"),
  gh("twitch", "Twitch", "Public", "Media"),
  gh("webflow", "Webflow", "Growth", "Web"),
  gh("anthropic", "Anthropic", "Growth", "AI"),
  gh("affirm", "Affirm", "Public", "Fintech"),
  gh("carta", "Carta", "Growth", "Fintech"),
  gh("checkr", "Checkr", "Growth", "HR tech"),
  gh("faire", "Faire", "Growth", "Marketplace"),
  gh("flexport", "Flexport", "Growth", "Logistics"),
  { ...gh("nuro", "Nuro", "Growth", "Autonomous vehicles"), strict: true },
  { ...gh("waymo", "Waymo", "Growth", "Autonomous vehicles"), strict: true },
  gh("pagerduty", "PagerDuty", "Public", "Developer tools"),
  gh("sofi", "SoFi", "Public", "Fintech"),
  gh("toast", "Toast", "Public", "Restaurant tech"),
  gh("twilio", "Twilio", "Public", "Communications"),
  gh("hubspot", "HubSpot", "Public", "Marketing software", "hubspotjobs"),
  gh("squarespace", "Squarespace", "Public", "Web"),
  gh("chime", "Chime", "Public", "Fintech"),
  gh("doordash", "DoorDash", "Public", "Marketplace", "doordashusa"),
  { ...gh("anduril", "Anduril", "Growth", "Defense", "andurilindustries"), strict: true },
  gh("vercel", "Vercel", "Growth", "Developer tools"),
  gh("lattice", "Lattice", "Growth", "HR tech"),
  gh("mercari", "Mercari", "Public", "Marketplace"),
  gh("nextdoor", "Nextdoor", "Public", "Social"),
  gh("zscaler", "Zscaler", "Public", "Security"),
  gh("tripadvisor", "Tripadvisor", "Public", "Travel"),
  gh("intercom", "Intercom", "Growth", "Customer support"),
  ab("amplitude", "Amplitude", "Public", "Analytics"),
  gh("braze", "Braze", "Public", "Marketing software"),
  gh("cockroachlabs", "Cockroach Labs", "Growth", "Databases"),
  gh("grafanalabs", "Grafana Labs", "Growth", "Observability"),
  gh("netlify", "Netlify", "Growth", "Developer tools"),
  gh("planetscale", "PlanetScale", "Growth", "Databases"),
  ab("sentry", "Sentry", "Growth", "Developer tools"),
  ab("snyk", "Snyk", "Growth", "Security"),
  gh("tailscale", "Tailscale", "Startup", "Networking"),
  ab("temporal", "Temporal", "Startup", "Developer tools"),
  ab("benchling", "Benchling", "Growth", "Biotech software"),
  gh("mixpanel", "Mixpanel", "Growth", "Analytics"),
  ab("thumbtack", "Thumbtack", "Growth", "Marketplace"),
  gh("verkada", "Verkada", "Growth", "Security"),
  ab("wealthsimple", "Wealthsimple", "Growth", "Fintech"),

  // Lever
  lv("palantir", "Palantir", "Public", "Data"),
  lv("spotify", "Spotify", "Public", "Media"),
  ab("plaid", "Plaid", "Growth", "Fintech"),
  { ...lv("zoox", "Zoox", "Growth", "Autonomous vehicles"), strict: true },
  { ...lv("shieldai", "Shield AI", "Growth", "Defense"), strict: true },
  lv("highspot", "Highspot", "Growth", "Sales software"),
  lv("outreach", "Outreach", "Growth", "Sales software"),
  lv("wealthfront", "Wealthfront", "Growth", "Fintech"),
  lv("whoop", "WHOOP", "Growth", "Health"),
  gh("attentive", "Attentive", "Growth", "Marketing software"),
  lv("ro", "Ro", "Growth", "Health"),
  ab("kong", "Kong", "Growth", "Developer tools"),
  lv("jumpcloud", "JumpCloud", "Growth", "Security"),
  { ...gh("neuralink", "Neuralink", "Startup", "Neurotech"), strict: true },

  // Ashby
  ab("openai", "OpenAI", "Growth", "AI"),
  ab("notion", "Notion", "Growth", "Productivity"),
  ab("ramp", "Ramp", "Growth", "Fintech"),
  ab("linear", "Linear", "Startup", "Developer tools"),
  ab("cohere", "Cohere", "Growth", "AI"),
  ab("perplexity", "Perplexity", "Growth", "AI"),
  ab("replit", "Replit", "Growth", "Developer tools"),
  ab("posthog", "PostHog", "Startup", "Analytics"),
  ab("supabase", "Supabase", "Startup", "Databases"),
  ab("runway", "Runway", "Startup", "AI"),
  ab("elevenlabs", "ElevenLabs", "Growth", "AI"),
  ab("harvey", "Harvey", "Growth", "AI"),
  ab("mercury", "Mercury", "Growth", "Fintech"),
  ab("confluent", "Confluent", "Public", "Data infra"),
  ab("airbyte", "Airbyte", "Startup", "Data infra"),
  ab("clickhouse", "ClickHouse", "Growth", "Databases"),
  ab("modal", "Modal", "Startup", "AI infra"),
  ab("hex", "Hex", "Startup", "Analytics"),
  ab("deepgram", "Deepgram", "Startup", "AI"),
  ab("zapier", "Zapier", "Growth", "Automation"),
  ab("watershed", "Watershed", "Growth", "Climate"),
  ab("pinecone", "Pinecone", "Startup", "AI infra"),
  ab("vanta", "Vanta", "Growth", "Security"),
  ab("deel", "Deel", "Growth", "HR tech"),
  ab("snowflake", "Snowflake", "Public", "Data infra"),
  ab("sierra", "Sierra", "Startup", "AI"),
  ab("decagon", "Decagon", "Startup", "AI"),
  gh("glean", "Glean", "Growth", "AI", "gleanwork"),
  ab("lambda", "Lambda", "Growth", "AI infra", "lambda"),
  ab("baseten", "Baseten", "Startup", "AI infra"),
  gh("together", "Together AI", "Startup", "AI infra", "togetherai"),
  ab("character", "Character.AI", "Startup", "AI", "character"),
  ab("neon", "Neon", "Startup", "Databases"),
  ab("render", "Render", "Startup", "Cloud"),
  ab("resend", "Resend", "Startup", "Developer tools"),
  ab("warp", "Warp", "Startup", "Developer tools"),
];
