// Starter company registry. Each entry is a public job board on Greenhouse,
// Lever or Ashby. The collector upserts this list into the companies table on
// startup; boards that answer 404 three runs in a row are switched off and
// listed on /status, so a wrong board name is harmless.
//
// To add a company: find its careers page. The board name is in the URL:
//   boards.greenhouse.io/{board} or job-boards.greenhouse.io/{board}
//   jobs.lever.co/{board}            (EU boards: jobs.eu.lever.co/{board} -> "eu:{board}")
//   jobs.ashbyhq.com/{board}
//   {tenant}.{shard}.myworkdayjobs.com/{site}  -> "{tenant}.{shard}/{site}" (check its robots.txt allows the site)
//   {tenant}.eightfold.ai/careers?domain={d}   -> "{tenant}.eightfold.ai|{d}" (Eightfold)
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
  hpe: "hpe.com", capitalone: "capitalone.com", redhat: "redhat.com", "motorola-solutions": "motorolasolutions.com",
  "analog-devices": "analog.com", "applied-materials": "appliedmaterials.com", kla: "kla.com", "thomson-reuters": "thomsonreuters.com",
  "sp-global": "spglobal.com", f5: "f5.com", servicetitan: "servicetitan.com", snap: "snap.com", "global-payments": "globalpayments.com",
  "ss-c": "ssctech.com", samsung: "samsung.com", "northrop-grumman": "northropgrumman.com", "booz-allen": "boozallen.com",
  rtx: "rtx.com", gdit: "gdit.com", "ge-aerospace": "geaerospace.com", "ge-healthcare": "gehealthcare.com", leidos: "leidos.com",
  cerence: "cerence.com", blackberry: "blackberry.com", yahoo: "yahooinc.com", expedia: "expediagroup.com", zillow: "zillow.com",
};
export const seedDomain = (slug: string) => DOMAINS[slug] ?? `${slug}.com`;

const gh = (slug: string, name: string, stage?: Stage, industry?: string, board = slug): SeedCompany => ({ slug, name, ats: "greenhouse", board, stage, industry });
const lv = (slug: string, name: string, stage?: Stage, industry?: string, board = slug): SeedCompany => ({ slug, name, ats: "lever", board, stage, industry });
/** Workday: board is "{tenant}.{shard}/{site}". */
const wd = (slug: string, name: string, board: string, stage?: Stage, industry?: string, strict = false): SeedCompany => ({ slug, name, ats: "workday", board, stage, industry, strict });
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

  // Workday (checked Dec 2026: the site answers and its robots.txt allows it).
  // Hardware-heavy employers are strict: only titles with a clear software word count.
  wd("nvidia", "NVIDIA", "nvidia.wd5/NVIDIAExternalCareerSite", "Public", "AI hardware", true),
  wd("salesforce", "Salesforce", "salesforce.wd12/External_Career_Site", "Public", "Enterprise software"),
  wd("adobe", "Adobe", "adobe.wd5/external_experienced", "Public", "Creative software"),
  wd("cisco", "Cisco", "cisco.wd5/Cisco_Careers", "Public", "Networking"),
  wd("intel", "Intel", "intel.wd1/External", "Public", "Semiconductors", true),
  wd("paypal", "PayPal", "paypal.wd1/jobs", "Public", "Fintech"),
  wd("workday", "Workday", "workday.wd5/Workday", "Public", "HR tech"),
  wd("hp", "HP", "hp.wd5/ExternalCareerSite", "Public", "Hardware", true),
  wd("hpe", "Hewlett Packard Enterprise", "hpe.wd5/Jobsathpe", "Public", "Cloud", true),
  wd("broadcom", "Broadcom", "broadcom.wd1/External_Career", "Public", "Semiconductors", true),
  wd("micron", "Micron", "micron.wd1/External", "Public", "Semiconductors", true),
  wd("crowdstrike", "CrowdStrike", "crowdstrike.wd5/crowdstrikecareers", "Public", "Security"),
  wd("mastercard", "Mastercard", "mastercard.wd1/CorporateCareers", "Public", "Fintech"),
  wd("capitalone", "Capital One", "capitalone.wd12/Capital_One", "Public", "Fintech"),
  wd("expedia", "Expedia Group", "expedia.wd108/search", "Public", "Travel"),
  wd("redhat", "Red Hat", "redhat.wd5/Jobs", "Public", "Open source"),
  wd("motorola-solutions", "Motorola Solutions", "motorolasolutions.wd5/Careers", "Public", "Public safety tech", true),
  wd("analog-devices", "Analog Devices", "analogdevices.wd1/External", "Public", "Semiconductors", true),
  wd("marvell", "Marvell", "marvell.wd1/MarvellCareers", "Public", "Semiconductors", true),
  wd("ciena", "Ciena", "ciena.wd5/Careers", "Public", "Networking", true),
  wd("cadence", "Cadence", "cadence.wd1/External_Careers", "Public", "Chip design software", true),
  wd("kla", "KLA", "kla.wd1/Search", "Public", "Semiconductors", true),
  wd("applied-materials", "Applied Materials", "amat.wd1/External", "Public", "Semiconductors", true),
  wd("zillow", "Zillow", "zillow.wd5/Zillow_Group_External", "Public", "Real estate tech"),
  wd("yahoo", "Yahoo", "ouryahoo.wd5/careers", "Growth", "Media"),
  wd("f5", "F5", "ffive.wd5/f5jobs", "Public", "Networking"),
  wd("thomson-reuters", "Thomson Reuters", "thomsonreuters.wd5/External_Career_Site", "Public", "Information services"),
  wd("sp-global", "S&P Global", "spgi.wd5/SPGI_Careers", "Public", "Financial data"),
  wd("transunion", "TransUnion", "transunion.wd5/TransUnion", "Public", "Financial data"),
  wd("ptc", "PTC", "ptc.wd1/PTC", "Public", "Industrial software"),
  wd("trimble", "Trimble", "trimble.wd1/TrimbleCareers", "Public", "Industrial software", true),
  wd("logitech", "Logitech", "logitech.wd5/Logitech", "Public", "Hardware", true),
  wd("zebra", "Zebra Technologies", "zebra.wd501/Zebra_careers", "Public", "Hardware", true),
  wd("guidewire", "Guidewire", "guidewire.wd5/external", "Public", "Insurance software"),
  wd("servicetitan", "ServiceTitan", "servicetitan.wd1/ServiceTitan", "Public", "Vertical SaaS"),
  wd("sonos", "Sonos", "sonos.wd1/Sonos", "Public", "Consumer hardware", true),
  wd("snap", "Snap", "snapchat.wd1/snap", "Public", "Social"),
  wd("genesys", "Genesys", "genesys.wd1/Genesys", "Growth", "Customer experience"),
  wd("cerence", "Cerence", "cerence.wd5/Cerence", "Public", "AI"),
  wd("blackberry", "BlackBerry", "bb.wd3/BlackBerry", "Public", "Security"),
  wd("visa", "Visa", "visa.wd5/Visa", "Public", "Fintech"),
  wd("fiserv", "Fiserv", "fiserv.wd5/EXT", "Public", "Fintech"),
  wd("fis", "FIS", "fis.wd5/SearchJobs", "Public", "Fintech"),
  wd("global-payments", "Global Payments", "tsys.wd1/TSYS", "Public", "Fintech"),
  wd("broadridge", "Broadridge", "broadridge.wd5/Careers", "Public", "Fintech"),
  wd("ss-c", "SS&C Technologies", "ssctech.wd1/SSCTechnologies", "Public", "Fintech"),
  wd("sabre", "Sabre", "sabre.wd1/SabreJobs", "Public", "Travel tech"),
  wd("samsung", "Samsung", "sec.wd3/Samsung_Careers", "Public", "Semiconductors", true),
  wd("northrop-grumman", "Northrop Grumman", "ngc.wd1/Northrop_Grumman_External_Site", "Public", "Defense", true),
  wd("booz-allen", "Booz Allen Hamilton", "bah.wd1/BAH_Jobs", "Public", "Defense tech", true),
  wd("rtx", "RTX", "globalhr.wd5/REC_RTX_Ext_Gateway", "Public", "Defense", true),
  wd("gdit", "General Dynamics IT", "gdit.wd5/External_Career_Site", "Public", "Defense tech", true),
  wd("leidos", "Leidos", "leidos.wd5/External", "Public", "Defense tech", true),
  wd("ge-aerospace", "GE Aerospace", "geaerospace.wd5/GE_ExternalSite", "Public", "Aerospace", true),
  wd("ge-healthcare", "GE HealthCare", "gehc.wd5/GEHC_ExternalSite", "Public", "Health tech", true),

  // Own career sites (checked Dec 2026: robots.txt allows the job API we read).
  { slug: "amazon", name: "Amazon", ats: "amazon", board: "amazon", stage: "Public", industry: "Cloud & e-commerce" },
  // Eightfold: board is "{host}|{employer domain}".
  { slug: "microsoft", name: "Microsoft", ats: "eightfold", board: "apply.careers.microsoft.com|microsoft.com", stage: "Public", industry: "Cloud & software" },
  { slug: "oracle", name: "Oracle", ats: "oracle", board: "eeho.fa.us2.oraclecloud.com|CX_45001", stage: "Public", industry: "Cloud & software" },
];

/**
 * Big employers on Workday with tech teams inside a mostly non-tech workforce (banks, retail,
 * consulting, health). They go to board_candidates instead: the verifier lets them in only if
 * they pass the tech-employer rule, and the collector keeps re-judging them.
 */
export const SEED_CANDIDATES: { ats: AtsName; board: string; name: string }[] = [
  ["Target", "target.wd5/targetcareers"], ["Nordstrom", "nordstrom.wd501/nordstrom_careers"], ["Morgan Stanley", "ms.wd5/External"],
  ["State Street", "statestreet.wd1/Global"], ["Fidelity Investments", "fmr.wd1/FidelityCareers"], ["Vanguard", "vanguard.wd5/vanguard_external"],
  ["Wells Fargo", "wf.wd1/WellsFargoJobs"], ["U.S. Bank", "usbank.wd1/US_Bank_Careers"], ["Truist", "truist.wd1/Careers"], ["PNC", "pnc.wd5/External"],
  ["BlackRock", "blackrock.wd1/BlackRock_Professional"], ["Northern Trust", "ntrs.wd1/northerntrust"], ["Raymond James", "raymondjames.wd1/RaymondJamesCareers"],
  ["CME Group", "cmegroup.wd1/cme_careers"], ["LPL Financial", "lplfinancial.wd1/External"], ["Ally", "ally.wd1/Ally"],
  ["Elevance Health", "elevancehealth.wd1/ANT"], ["CVS Health", "cvshealth.wd1/CVS_Health_Careers"], ["athenahealth", "athenahealth.wd1/External"],
  ["Boeing", "boeing.wd1/EXTERNAL_CAREERS"], ["GE Vernova", "gevernova.wd5/Vernova_ExternalSite"], ["General Motors", "generalmotors.wd5/Careers_GM"],
  ["Accenture", "accenture.wd103/AccentureCareers"], ["Avanade", "accenture.wd103/AvanadeCareers"], ["PwC", "pwc.wd3/Global_Experienced_Careers"],
  ["Gartner", "gartner.wd5/EXT"], ["IQVIA", "iqvia.wd1/IQVIA"], ["Medtronic", "medtronic.wd1/MedtronicCareers"], ["Illumina", "illumina.wd1/illumina-careers"],
  ["Dexcom", "dexcom.wd1/Dexcom"], ["ResMed", "resmed.wd3/ResMed_External_Careers"], ["Philips", "philips.wd3/jobs-and-careers"],
  ["Intuitive", "intuitive.wd1/irtc_careers"], ["Unisys", "unisys.wd5/External"], ["Warner Bros. Discovery", "warnerbros.wd5/global"],
  ["Sony", "sonyglobal.wd1/SonyGlobalCareers"], ["Kyndryl", "kyndryl.wd5/KyndrylProfessionalCareers"], ["Salesforce (MuleSoft)", "salesforce.wd12/Mulesoft_Careersite"],
].map(([name, board]) => ({ ats: "workday" as const, board, name }));

