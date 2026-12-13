// Public contact address for the site. It forwards to the owner's inbox (Cloudflare Email
// Routing), and every email we send uses it as Reply-To, so replies reach a person.
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "hello@techjobboard.dev";
