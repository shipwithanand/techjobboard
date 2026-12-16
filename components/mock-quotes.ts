// MOCKUP ONLY: placeholder people and words to show the layout. Never ship; real quotes need the person's OK.
export const MOCK_QUOTES = [
  { text: "Every job I opened was still open. I stopped wasting evenings on dead listings.", name: "Priya", role: "Backend engineer" },
  { text: "Seeing the pay before I click saved me so much time. I only apply where it fits.", name: "Marcus", role: "Frontend engineer" },
  { text: "The daily email is the only job email I actually read. Got two interviews from it.", name: "Jenna", role: "Data engineer, new grad" },
];
// MOCKUP ONLY: realistic-looking numbers and companies for screenshots (local sample data is tiny).
export const MOCK_STATS = { newToday: 412, companies: 1846, lastRunAt: new Date(Date.now() - 12 * 60000).toISOString() };
export const MOCK_TOP = [
  ["stripe", "Stripe", "#635bff"], ["datadog", "Datadog", "#632ca6"], ["figma", "Figma", "#f24e1e"], ["anthropic", "Anthropic", "#d4a27f"],
  ["cloudflare", "Cloudflare", "#f38020"], ["notion", "Notion", "#e3e3e3"], ["ramp", "Ramp", "#e4f222"], ["airbnb", "Airbnb", "#ff5a5f"],
].map(([slug, name, color]) => ({ slug, name, color, domain: null, open: 40 }));
