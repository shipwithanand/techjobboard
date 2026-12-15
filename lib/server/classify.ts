// Rules that decide whether a posting is a tech role, and read level, work
// setting, pay, experience and on-call from it. All plain regexes so they are
// easy to tune: add a case to tests/classify.test.ts when you change one.
import type { Level, WorkSetting } from "../types";

// We list software roles: people who build and run software, data and ML systems.
// Gates, in order. Add a case to tests/classify.test.ts when you change one.

const rx = (terms: string[]) => new RegExp("\\b(" + terms.join("|") + ")\\b", "i");

// 1a. Never tech, whatever else the title says.
const NEVER = rx([
  "chip",
  "developer (marketing|engagement)", "physical design", "rtl", "soc engineer", "asic", "silicon", "technician", "recruit\\w*", "sourcer", "technical writer",
  "docs (engineer|lead)", "documentation", "designer", "ux research\\w*", "user research\\w*", "product manager", "program manager", "project manager",
  "program engineering manager", "sales engineer", "account executive", "chief of staff", "strategic sourcing", "sourcing manager",
  "procurement manager", "solutions? engineering manager", "pre-?sales", "presale",
]);

// 1b. Not tech unless the title also names a clear software role
//     ("Software Engineer, Radar" stays; "Radar Systems Engineer" doesn't).
const NOT_TECH = rx([
  // sales and customer-facing technical roles
  "sales", "pre-?sales", "solutions? (engineer\\w*|architect\\w*|consult\\w*)", "customer (engineer\\w*|success|architect|value|reliability|service)",
  "support engineer", "technical support", "technical success", "field (engineer\\w*|application|cto|service)", "implementation",
  "partner engineer", "forward[- ]deployed", "deployment (lead|engineer|strategist)", "value engineer\\w*", "account (engineer\\w*|manager|director)",
  "consulting (engineer|architect)", "professional services", "technical services", "escalations? engineer", "engagement (architect|manager)",
  "outcomes? (architect|manager)", "success architect", "applied ai architect\\w*", "integrations? (engineer\\w*|architect)",
  "technical account", "customer education", "enablement", "devrel", "developer (relations|advocate)", "evangelist", "demo (experience )?engineer",
  "content engineer", "gtm", "go[- ]to[- ]market", "legal engineer", "certification architect", "learning specialist",
  // corporate IT, business systems, compliance
  "it engineer", "it (systems|operations)", "system administrator", "sysadmin", "help ?desk", "workday", "salesforce", "sap", "zendesk",
  "atlassian", "servicenow", "netsuite", "plm", "enterprise (applications?|application development|architect)",
  "business (systems|technology|applications)", "people systems", "financial systems", "grc", "compliance", "identity automation",
  "iam engineer", "corporate network", "unified communications", "av engineer", "office technology", "network operations",
  "it associate", "it (client|endpoint|infrastructure|support|field)", "endpoint management", "sharepoint",
  "collaboration (platforms?|engineer)", "microsoft 365", "m365", "office 365", "intune", "jamf", "resident engineer",
  // operations roles
  "data centers?", "rack integration", "structured cabling", "fleet operations", "technical operations", "mission (operations|planning)",
  "production operations", "product operations", "data operations", "finops", "sourcing", "supplier", "procurement",
  // hardware and physical engineering
  "mechanical", "electrical", "electromechanical", "electronics", "mechanisms", "propulsion", "thermal", "fluids?", "fuel", "actuation",
  "mass properties", "structures", "structural", "materials", "metrology", "welding", "battery", "industrial\\w*", "manufacturing",
  "process engineer", "quality (engineer\\w*|inspector|manager)", "product quality", "equipment quality", "reliability and sustainment",
  "hardware (reliability|quality|test|systems|design|engineer)", "flight test", "hardware test", "laser", "optical", "rf", "radar", "emc",
  "harness", "pcb", "signal integrity", "power integrity", "power systems?", "avionics", "airworthiness", "aviation", "gnc", "utm engineer",
  "loads and dynamics", "mrb", "npi", "repair", "geotechnical", "civil", "chemical", "facilities", "hvac", "construction", "ehs", "vehicle",
  "steering", "body", "controls engineer", "power generation", "compute systems architect", "integration (and|&) test",
  "test (and|&) evaluation", "systems integration", "integration engineer", "payloads?", "launcher", "chief engineer",
  "physical security", "systems? safety", "safety engineer", "cad", "cae", "closures?", "chassis", "powertrain", "drivetrain",
  "interiors?", "exteriors?", "seating", "glazing", "bom", "project controls?", "applications? engineer\\w*", "chillers?", "refrigeration",
  // civil, infrastructure and building engineering (engineering and construction firms post these as plain "Engineer")
  "rail(road|ways?)?", "train control", "transit", "transportation (engineer\\w*|design\\w*|project|planning|planner)", "intelligent transportation",
  "traffic engineer", "traffic (signal\\w*|operations|safety|design)", "traffic\\s*/\\s*its", "highways?",
  "roadways?", "bridges?", "crossings?", "pavement", "water", "wastewater", "stormwater", "drainage", "hydraulics?",
  "hydrolog\\w*", "hydrogeolog\\w*", "geolog\\w*", "environmental", "surveyor", "surveying", "land survey\\w*", "estimators?",
  "estimating", "cost engineer", "plumbing", "piping", "mep", "bim", "revit", "fire protection", "acoustic\\w*", "lighting",
  "landscape", "utilit(y|ies)", "substation", "transmission", "distribution (planning )?engineer", "nuclear", "commissioning",
  "(qa|qc|qa/qc|project|building|construction|bridge|dimensional) inspector",
  "postdoc\\w*", "post-doctoral", "superintendent", "foreman", "drafter", "draftsperson", "architectural", "resident engineer",
]);

// A title that names a software role outright. Lets it past list 1b.
const SWE =
  /software (engineer|developer|development)|\bswe\b|\bsde\b|full[- ]?stack|back[- ]?end|front[- ]?end engineer|data scien|data engineer|machine learning|\bml engineer|security engineer|site reliability|\bsre\b|devops|firmware|embedded software|\bdeveloper\b(?! (relations|advocate|marketing|gtm|experience|documentation|evangel))/i;

// 2. Skipped unless the title is clearly engineering ("Software Engineer, Finance Platform" stays).
const NOT_TECH_UNLESS_ENG =
  /\b(business development|talent|marketing|support|legal|counsel|attorney|paralegal|finance|financial|accountant|accounting|payroll|people|hr|human resources|nurse|clinical|physician|content|copywriter|operations|office|assistant|analyst|strategist|consultant|specialist|manager)\b/i;
const ENG_WORD = /software|developer|engineer(ing)?\b|scien(ce|tist)|machine learning|\bsre\b|devops|programmer|architect|\bsdet\b|\bsde\b|technical staff/i;

// 3. A software signal. Needed for every title at hardware-heavy companies
//    ("strict" in the company list), where "Systems Engineer" means aerospace.
const SOFTWARE_SIGNAL =
  /software|developer|\bswe\b|\bsde\b|programmer|back[- ]?end|front[- ]?end|full[- ]?stack|web|mobile|\bios\b|android|machine learning|\bml\b|\bai\b|data (engineer|scien|platform|infrastructure)|analytics engineer|devops|\bsre\b|site reliability|infrastructure|platform|cloud|security|firmware|embedded|autonomy|perception|simulation|robotics software|computer vision|research (engineer|scientist)|technical staff|\bsdet\b|test automation|distributed systems|kubernetes|linux|database/i;

/** True when a title names software work outright, not just "Engineer". */
export const hasSoftwareSignal = (title: string) => SOFTWARE_SIGNAL.test(title);

/**
 * True when most of a company's "tech" titles are bare "Engineer" titles with no software word,
 * as at engineering and construction firms ("Rail Crossing Engineer", "Project Engineer"). Such
 * a company should be strict: only titles with a clear software signal count.
 */
export const mostlyNonSoftwareTitles = (titles: string[]) => {
  const distinct = [...new Set(titles.map((t) => t.toLowerCase().trim()))];
  if (distinct.length < MIN_TITLES_FOR_SIGNAL_CHECK) return false;
  return distinct.filter((t) => SOFTWARE_SIGNAL.test(t)).length / distinct.length < SIGNAL_SHARE_STRICT;
};
const MIN_TITLES_FOR_SIGNAL_CHECK = 5;
const SIGNAL_SHARE_STRICT = 0.3;

// First match wins, so more specific families come first.
const FAMILY_RULES: [string, RegExp][] = [
  ["Eng management", /\b(engineering manager|sdm|software development manager|manager,? [\w &/-]{0,40}engineering|manager,? (software )?engineering|manager [iv]+,? engineering|(head|director|vp|vice president),? (of )?(software )?engineering|engineering director|(director|head),? (platform|infrastructure|ml|data)|\bcto\b|chief technology officer|tech lead manager)\b/i],
  ["Security", /\b(security|appsec|application security|detection|threat|offensive|red team|penetration|pentest|cryptograph|infosec|vulnerability|incident response|zero day|privacy engineer)\b/i],
  ["ML / AI", /\b(machine learning|ml|ai|artificial intelligence|deep learning|computer vision|nlp|natural language|llm|applied scientist|research (scientist|engineer)|researcher|mlops|perception|inference|model (training|evaluation)|evals?)\b/i],
  ["Data", /\b(data (engineer\w*|scien\w*|platform|infrastructure|architect|analyst)|analytics engineer|business intelligence|bi engineer|data warehouse|etl)\b/i],
  ["QA / Test", /\b(qa|quality assurance|test engineer|sdet|test automation|engineer in test|software (development )?engineer,? test)\b/i],
  ["Mobile", /\b(ios|android|mobile|react native|flutter|swift)\b/i],
  ["Embedded", /\b(embedded|firmware|kernel|robotics|autonomy|controls software|gpu|compiler|operating systems)\b/i],
  ["Infra / SRE", /\b(site reliability|sre|devops|dev ops|infrastructure|platform engineer|cloud (engineer|architect)|production engineer|systems engineer|network engineer|release engineer|build engineer|developer productivity|engineering productivity|devex|database (administrator|reliability|engineer)|dba|kubernetes|observability|storage engineer|linux engineer)\b/i],
  ["Frontend", /\b(front[- ]?end|ui engineer|web engineer|design engineer|design systems engineer|javascript engineer|web developer)\b/i],
  ["Full-stack", /\bfull[- ]?stack\b/i],
  ["Backend", /\b(back[- ]?end|server[- ]side|api engineer|distributed systems|payments engineer|java engineer)\b/i],
  ["Software", /\b(software|developer|programmer|swe|sde|member of technical staff|mts|engineer|engineering lead|coder)\b/i],
];

// Titles that need a word like "engineer" next to the family's keyword.
const ROLE_WORD = /engineer|developer|scien|architect|sre|devops|programmer|researcher|technical staff|swe|sde|sdet|dba|analyst|qa|tester/i;

/**
 * The role family for a tech job, or null if it isn't a tech role.
 * `strict`: the company hires lots of hardware engineers, so only titles with a clear software signal count.
 */
export function classifyFamily(title: string, department?: string | null, opts: { strict?: boolean } = {}): string | null {
  const t = title.replace(/[()[\]|]/g, " ").replace(/\s+/g, " ");
  if (NEVER.test(t)) return null;
  if (NOT_TECH.test(t) && !SWE.test(t)) return null;
  if (NOT_TECH_UNLESS_ENG.test(t) && !ENG_WORD.test(t)) {
    // Data analysts are the one analyst role we keep.
    if (!/\bdata analyst\b/i.test(t)) return null;
  }
  if (opts.strict && !SOFTWARE_SIGNAL.test(t)) return null;
  for (const [family, re] of FAMILY_RULES) if (re.test(t)) {
    // "AI" or "Security" alone in a non-engineering title (e.g. "AI Product Lead") isn't enough.
    if (family !== "Software" && family !== "Eng management" && !ROLE_WORD.test(t)) continue;
    return family;
  }
  // Generic titles in an engineering department, e.g. "Tech Lead, Payments".
  if (!opts.strict && department && /engineering|r&d|research and development|technology/i.test(department) && /\b(tech lead|staff|principal)\b/i.test(t)) return "Software";
  return null;
}

export function classifyLevel(title: string, yoeMin: number | null): Level {
  const t = title;
  if (/\b(intern|internship|co-?op|apprentice)\b/i.test(t)) return "Intern";
  if (/\b(staff|principal|distinguished|fellow|head of|director|vp|vice president|chief|architect)\b/i.test(t)) return "Staff+";
  if (/\b(senior|sr\.?|lead|iii|iv|level 3|l5)\b/i.test(t)) return "Senior";
  if (/\b(new grad|graduate|university|entry[- ]level|junior|jr\.?|early career|associate)\b|\b(engineer|developer) i\b|\b(engineer|developer),? 1\b/i.test(t)) return "New grad";
  if (yoeMin != null) {
    if (yoeMin >= 8) return "Staff+";
    if (yoeMin >= 5) return "Senior";
    if (yoeMin <= 1) return "New grad";
  }
  return "Mid";
}

/** Above this, a number is far more likely company history than a requirement. */
const MAX_YOE = 15;
// "N years" must be tied to the candidate: "years of experience", "years working/building ...",
// "years in backend development". Up to four words may sit between "years" and "experience".
const YOE_RE =
  /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?)?\s*(?:years?|yrs?)(?:['’]s?)?\s*(?:(?:of\s+)?(?:[a-z/-]+\s+){0,4}?(?:experience|exp\b)|(?:of\s+)?(?:hands-on\s+|professional\s+)?(?:working|building|developing|writing|designing|programming|coding|shipping|leading|managing)\b|in\s+(?!business\b|the\s+(?:market|industry|business)\b|operation\b|existence\b))/gi;
// Text just before or after the number that says it's about the company, not the job.
// Kept narrow on purpose: "you have 5+ years of experience delivering software" is a requirement.
const HISTORY_BEFORE = /\b(?:founded|for\s+(?:over|more\s+than|nearly|almost|the\s+(?:past|last))|(?:company|firm|it|that|which)\s+has(?:\s+been)?|has\s+been|we(?:['’]ve|\s+have)(?:\s+been)?|history|legacy|track\s+record|celebrat\w*|decades?)\b[^.!?\n]{0,60}$/i;
const HISTORY_AFTER = /^[^.!?\n]{0,40}\b(?:ago|history|in\s+business|track\s+record)\b/i;

/** Years of experience asked for, e.g. "5+ yrs" or "3–5 yrs". */
export function readYoe(text: string): { label: string; min: number | null } {
  for (const m of text.matchAll(YOE_RE)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : null;
    if (a > MAX_YOE || (b != null && (b > MAX_YOE + 5 || b < a))) continue;
    const at = m.index ?? 0;
    if (HISTORY_BEFORE.test(text.slice(Math.max(0, at - 80), at))) continue;
    if (HISTORY_AFTER.test(text.slice(at + m[0].length, at + m[0].length + 60))) continue;
    return { label: b && b > a ? `${a}–${b} yrs` : `${a}+ yrs`, min: a };
  }
  return { label: "", min: null };
}

export function classifySetting(direct: WorkSetting | null, locations: string[], text: string): WorkSetting {
  if (direct) return direct;
  const loc = locations.join(" | ");
  if (/\bhybrid\b/i.test(loc)) return "Hybrid";
  if (/\bremote\b|anywhere|distributed/i.test(loc)) return "Remote";
  if (/\bhybrid\b/i.test(text) && /\b(days?|week|office)\b/i.test(text)) return "Hybrid";
  if (/\b(fully remote|100% remote|remote[- ]first|this (role|position) is remote|work from anywhere)\b/i.test(text)) return "Remote";
  return "Onsite";
}

export { readPay } from "./pay";

export function readOnCall(text: string): boolean {
  return /\bon[- ]?call\b|pager ?duty rotation|pager rotation/i.test(text) && !/\b(no|without|never) on[- ]?call\b/i.test(text);
}

// Visa sponsorship, as the posting states it. "no" wins when a posting says both
// ("we can't sponsor visas for this role" is the common case). null = not mentioned.
const VISA_NO = [
  /\b(unable|not able|cannot|can ?not|can't|will not|won't|do(es)? not|don't|doesn't|not (currently )?(able|in a position|offering|providing)|are not|is not|no)\b[^.;\n]{0,60}\bsponsor/i,
  /\bwithout (the need for |requiring |requirement of |needing )?(current or future |future |any |employer |company )?(visa |immigration |work authorization )?sponsorship/i,
  /\bsponsorship[^.;\n]{0,40}\b(is |are |will )?(not|un)[- ]?(be )?(available|provided|offered|possible|supported|an option)/i,
  /\bno (visa |immigration )?sponsorship\b/i,
];
const VISA_YES = [
  /\b(visa|h-?1b|immigration|work permit|relocation and visa)\b[^.;\n]{0,40}\bsponsor/i,
  /\bsponsor\w*[^.;\n]{0,40}\b(visas?|h-?1b|work permits?|immigration)\b/i,
  /\b(we|will|can|do|happy to|able to)\s+(can\s+|will\s+|do\s+)?sponsor\b/i,
  /\bsponsorship (is )?(available|offered|provided|possible)\b/i,
];
export function readVisa(text: string): "yes" | "no" | null {
  if (!/sponsor/i.test(text)) return null;
  if (VISA_NO.some((r) => r.test(text))) return "no";
  if (VISA_YES.some((r) => r.test(text))) return "yes";
  return null;
}

// Needs a government security clearance (Secret, TS/SCI, public trust ...).
export function readClearance(title: string, text: string): boolean {
  const s = `${title}\n${text}`;
  if (/\b(no|not)\b[^.\n]{0,20}\bclearance (is )?required/i.test(s)) return false;
  return /\b(security clearance|secret clearance|top secret|ts\s*\/\s*sci|ts-sci|active (secret|ts\b)|(dod|government|federal) clearance|clearance (is )?required|(hold|have|possess|obtain|maintain)[^.\n]{0,40}\bclearance|public trust)\b/i.test(s);
}

export type EmploymentType = "full_time" | "part_time" | "contract" | "internship" | "temporary";

// The ATS value when it sends one (Lever "commitment", Ashby "employmentType"), else the title.
export function readEmploymentType(atsValue: string | null, title: string): EmploymentType | null {
  const t = title.toLowerCase();
  if (/\b(intern|internship|co-?op)\b/.test(t)) return "internship";
  const v = (atsValue ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (v.includes("intern")) return "internship";
  if (v.includes("contract") || v.includes("freelance")) return "contract";
  if (v.includes("temp") || v.includes("seasonal")) return "temporary";
  if (v.includes("parttime")) return "part_time";
  if (v.includes("fulltime") || v === "permanent" || v === "regular") return "full_time";
  if (/\b(contract|contractor|freelance)\b/.test(t)) return "contract";
  if (/\bpart[- ]time\b/.test(t)) return "part_time";
  if (/\b(temporary|temp)\b/.test(t)) return "temporary";
  return null;
}
