// Writes a sample alert email to .preview/alert-email.html (and .txt) so it can be opened in a browser.
// Usage: npm run preview:alert-email [-- Instant|Weekly]
import { mkdirSync, writeFileSync } from "node:fs";
import { renderDigest, type Digest, type DigestFrequency } from "../lib/alert-email";

const site = "https://techjobboard.dev";
const freq = (process.argv[2] as DigestFrequency) || "Daily digest";
const job = (id: number, title: string, company: string, color: string, location: string, setting: string, pay: [number, number] | null, h: number, visa: "yes" | null = null) => ({
  url: `${site}/jobs/${id}-${company.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  title, company, color, location, setting, pay, postedHoursAgo: h, visa,
});

export const sample: Digest = {
  frequency: freq,
  dateLabel: "Thursday, Dec 10",
  email: "you@example.com",
  siteUrl: site,
  manageUrl: `${site}/alerts`,
  unsubscribeUrl: `${site}/email/unsubscribe?t=sample`,
  frequencyUrl: (f) => `${site}/email/frequency?t=sample&f=${encodeURIComponent(f)}`,
  sections: [
    {
      alertName: "Senior backend, remote",
      summary: "Senior · Backend · Remote · $150k+",
      total: 8,
      searchUrl: `${site}/search?level=Senior&family=Backend&setting=Remote&minPay=150`,
      jobs: [
        job(48213, "Senior Backend Engineer, Payments", "Stripe", "#c9b8ff", "Remote, US", "Remote", [185, 260], 3, "yes"),
        job(48190, "Senior Software Engineer, Platform", "Ramp", "#d3f9d8", "Remote, US", "Remote", [170, 230], 6),
        job(48177, "Senior Go Engineer, Data Infra", "Vercel", "#ffd6e3", "Remote, US", "Remote", [160, 220], 9, "yes"),
        job(48102, "Senior Backend Engineer (Python)", "Notion", "#fff1b8", "Remote, US", "Remote", null, 14),
        job(48093, "Senior API Engineer", "Plaid", "#cfe8ff", "Remote, US", "Remote", [175, 240], 20),
      ],
    },
    {
      alertName: "New grad, NYC",
      summary: "New grad · Onsite · New York, NY",
      total: 2,
      searchUrl: `${site}/search?level=New+grad&q=new+york`,
      jobs: [
        job(48201, "Software Engineer, New Grad 2027", "Datadog", "#e7dcff", "New York, NY", "Onsite", [140, 155], 5, "yes"),
        job(48166, "Associate Software Engineer", "Ramp", "#d3f9d8", "New York, NY", "Hybrid", [135, 150], 11),
      ],
    },
  ],
};

if (process.argv[1]?.endsWith("preview-alert-email.ts")) write();

function write() {
const out = renderDigest(sample);
mkdirSync(".preview", { recursive: true });
writeFileSync(".preview/alert-email.html", out.html);
writeFileSync(".preview/alert-email.txt", `Subject: ${out.subject}\n\n${out.text}`);
console.log(`Subject: ${out.subject}\nWrote .preview/alert-email.html and .preview/alert-email.txt`);
}
