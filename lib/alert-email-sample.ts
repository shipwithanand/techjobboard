// Made-up alert email content for the preview page (/email/preview), the preview script and tests.
import type { Digest, DigestFrequency } from "./alert-email";

export function sampleDigest(site: string, frequency: DigestFrequency = "Daily digest"): Digest {
  const job = (id: number, title: string, company: string, domain: string, color: string, location: string, setting: string, pay: [number, number] | null, h: number, visa: "yes" | null = null) => ({
    url: `${site}/search`,
    title, company, color, location, setting, pay, postedHoursAgo: h, visa,
    logoUrl: `${site}/api/logo?d=${domain}`,
  });
  return {
    frequency,
    dateLabel: "Thursday, Dec 10",
    email: "you@example.com",
    siteUrl: site,
    manageUrl: `${site}/alerts`,
    unsubscribeUrl: `${site}/alerts`,
    frequencyUrl: () => `${site}/alerts`,
    sections: [
      {
        alertName: "Senior backend, remote",
        summary: "Senior · Backend · Remote · $150k+",
        total: 8,
        searchUrl: `${site}/search?level=Senior&family=Backend&setting=Remote&minPay=150`,
        jobs: [
          job(1, "Senior Backend Engineer, Payments", "Stripe", "stripe.com", "#c9b8ff", "Remote, US", "Remote", [185, 260], 3, "yes"),
          job(2, "Senior Software Engineer, Platform", "Ramp", "ramp.com", "#d3f9d8", "Remote, US", "Remote", [170, 230], 6),
          job(3, "Senior Go Engineer, Data Infra", "Vercel", "vercel.com", "#ffd6e3", "Remote, US", "Remote", [160, 220], 9, "yes"),
          job(4, "Senior Backend Engineer (Python)", "Notion", "notion.so", "#fff1b8", "Remote, US", "Remote", null, 14),
          job(5, "Senior API Engineer", "Plaid", "plaid.com", "#cfe8ff", "Remote, US", "Remote", [175, 240], 20),
        ],
      },
      {
        alertName: "New grad, NYC",
        summary: "New grad · Onsite · New York, NY",
        total: 2,
        searchUrl: `${site}/search?level=New+grad&q=new+york`,
        jobs: [
          job(6, "Software Engineer, New Grad 2027", "Datadog", "datadoghq.com", "#e7dcff", "New York, NY", "Onsite", [140, 155], 5, "yes"),
          job(7, "Associate Software Engineer", "Ramp", "ramp.com", "#d3f9d8", "New York, NY", "Hybrid", [135, 150], 11),
        ],
      },
    ],
  };
}
