// Writes a sample alert email to .preview/alert-email.html (and .txt) so it can be opened in a browser.
// Usage: npm run preview:alert-email [-- Instant|Weekly]
// The deployed site shows the same sample, with real logos, at /email/preview.
import { mkdirSync, writeFileSync } from "node:fs";
import { renderDigest, type DigestFrequency } from "../lib/alert-email";
import { sampleDigest } from "../lib/alert-email-sample";

const out = renderDigest(sampleDigest(process.env.SITE_URL || "https://techjobboard.dev", (process.argv[2] as DigestFrequency) || "Daily digest"));
mkdirSync(".preview", { recursive: true });
writeFileSync(".preview/alert-email.html", out.html);
writeFileSync(".preview/alert-email.txt", `Subject: ${out.subject}\n\n${out.text}`);
console.log(`Subject: ${out.subject}\nWrote .preview/alert-email.html and .preview/alert-email.txt`);
