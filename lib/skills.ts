// Skill dictionary used to read resumes and jobs. Keys are the canonical
// names shown in the UI; values are extra spellings to look for.
// Grows over time; the Python matcher will replace this with a taxonomy table.
export const SKILL_ALIASES: Record<string, string[]> = {
  Go: ["golang"],
  Python: [],
  Rust: [],
  "C++": ["cpp"],
  C: [],
  Java: [],
  Kotlin: [],
  Scala: [],
  Ruby: ["rails", "ruby on rails"],
  PHP: [],
  "C#": ["csharp", ".net", "dotnet"],
  TypeScript: ["ts"],
  JavaScript: ["js", "es6"],
  "Node.js": ["node", "nodejs"],
  React: ["react.js", "reactjs"],
  "Next.js": ["nextjs"],
  Vue: ["vue.js", "vuejs"],
  Angular: [],
  Swift: [],
  SwiftUI: [],
  "Objective-C": [],
  Android: [],
  Flutter: [],
  "React Native": [],
  GraphQL: [],
  gRPC: [],
  REST: ["rest api", "restful"],
  SQL: ["mysql", "sql server"],
  Postgres: ["postgresql", "psql"],
  MongoDB: ["mongo"],
  Redis: [],
  Elasticsearch: ["opensearch"],
  Kafka: [],
  Spark: ["pyspark"],
  Airflow: [],
  dbt: [],
  Snowflake: [],
  BigQuery: [],
  AWS: ["amazon web services", "ec2", "s3", "aws lambda"],
  GCP: ["google cloud"],
  Azure: [],
  Kubernetes: ["k8s"],
  Docker: [],
  Terraform: [],
  Prometheus: [],
  Grafana: [],
  Linux: ["unix"],
  ROS: [],
  PyTorch: ["torch"],
  TensorFlow: [],
  "LLM apps": ["llm", "llms", "langchain", "rag", "openai", "large language model"],
  Statistics: ["statistical", "a/b testing"],
  "Distributed systems": ["distributed system", "distributed computing"],
  "Detection rules": ["siem", "detection engineering", "sigma rules"],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Word-boundary matcher that also works for names like C++, C#, Node.js.
function finder(term: string) {
  return new RegExp(`(^|[^a-z0-9+#])${escape(term.toLowerCase())}(?=$|[^a-z0-9+#])`, "i");
}

const PATTERNS = Object.entries(SKILL_ALIASES).map(([name, aliases]) => ({
  name,
  // Single letters like "C" are too noisy in prose; only match them in lists.
  res: [name, ...aliases].map((t) => (t.length === 1 ? new RegExp(`(^|[,|/•·\\n(])\\s*${escape(t)}\\s*(?=[,|/•·\\n)])`) : finder(t))),
}));

const LANGS = "Python|Java|Rust|C\\+\\+|C#|Ruby|Scala|Kotlin|TypeScript|JavaScript|Node(?:\\.js)?|Elixir|Erlang|PHP|Swift";
const GO_LANG = new RegExp(`\\bGo\\s*(?:,|/|\\(golang\\)|or|and)\\s*(?:${LANGS})\\b|\\b(?:${LANGS})\\s*(?:,|/|or|and)\\s*(?:\\w+\\s*,\\s*){0,4}Go\\b(?!-)|\\bGo\\s+(?:developer|engineer|services?|microservices|programming|language|code|backend)\\b|\\bin Go\\b`);

export function findSkills(text: string): string[] {
  const found = new Set<string>();
  for (const p of PATTERNS) if (p.res.some((r) => r.test(text))) found.add(p.name);
  // "Go" in plain English ("go to market") causes false hits: require tech context.
  // Only count "Go" when written as the language: golang, "Go developer", or next to another language in a list.
  if (found.has("Go") && !(/golang/i.test(text) || GO_LANG.test(text))) found.delete("Go");
  // "Flutter" is also a company (FanDuel's parent): need mobile context.
  if (found.has("Flutter") && !/\bdart\b|mobile|\bios\b|android|cross[- ]platform/i.test(text)) found.delete("Flutter");
  return [...found].sort((a, b) => a.localeCompare(b));
}

export const ALL_SKILLS = Object.keys(SKILL_ALIASES).sort((a, b) => a.localeCompare(b));
