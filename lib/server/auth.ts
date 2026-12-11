import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins/magic-link";
import { Pool } from "pg";
import { sendEmail, signInEmail } from "./email";
import { logEvent } from "./events";
import { notifySignup } from "./admin-notify";
import { signupMethod } from "../admin-notice";

// Better Auth (open source, runs inside this app, no per-user fees). Users, sessions and
// sign-in tokens live in the same Postgres as the jobs (tables in schema.ts).

const dbUrl = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;

/** The site's public address: BETTER_AUTH_URL, else SITE_URL, else this Vercel deployment. */
function baseURL() {
  const explicit = process.env.BETTER_AUTH_URL ?? process.env.SITE_URL;
  if (explicit && process.env.VERCEL_ENV !== "preview") return explicit;
  if (process.env.VERCEL_BRANCH_URL) return `https://${process.env.VERCEL_BRANCH_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return explicit ?? "http://localhost:3000";
}

const trustedOrigins = [process.env.SITE_URL, process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`, process.env.VERCEL_BRANCH_URL && `https://${process.env.VERCEL_BRANCH_URL}`]
  .filter((x): x is string => !!x)
  .map((u) => u.replace(/\/$/, ""));

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, prompt: "select_account" as const } }
    : undefined;

export const googleEnabled = !!google;
export const authEnabled = () => !!dbUrl;

function create() {
  return betterAuth({
    appName: "TechJobBoard",
    baseURL: baseURL(),
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins,
    database: new Pool({
      connectionString: dbUrl,
      max: 3,
      ssl: dbUrl && /localhost|127\.0\.0\.1/.test(dbUrl) ? false : { rejectUnauthorized: false },
    }),
    // Same table names as Better Auth's defaults, prefixed so they don't clash with ours.
    user: { modelName: "auth_user" },
    session: {
      modelName: "auth_session",
      expiresIn: 60 * 60 * 24 * 60, // stay signed in for 60 days
      updateAge: 60 * 60 * 24, // slide the expiry at most once a day
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: {
      modelName: "auth_account",
      // Google says the email is verified, so a Google sign-in joins an account made by email link.
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },
    verification: { modelName: "auth_verification" },
    // Count sign-ups (anonymously: no id or email in the event), and email the owner
    // (ADMIN_NOTIFY_EMAIL) after the response, so the sign-in never waits on it.
    databaseHooks: {
      user: {
        create: {
          after: async (user, ctx) => {
            // Google sign-ups come through /callback/:id with id "google".
            const c = ctx as { path?: string; params?: { id?: string }; body?: { provider?: string } } | null;
            notifySignup(user, signupMethod(`${c?.path ?? ""} ${c?.params?.id ?? ""} ${c?.body?.provider ?? ""}`));
            await logEvent("signup");
          },
        },
      },
    },
    socialProviders: google,
    rateLimit: {
      enabled: true,
      // Serverless instances don't share memory, so count requests in Postgres.
      storage: "database",
      modelName: "auth_rate_limit",
      window: 60,
      max: 60,
    },
    plugins: [
      magicLink({
        expiresIn: 15 * 60,
        storeToken: "hashed",
        // Per IP address, for sending and for opening links. Protects the free email quota.
        rateLimit: { window: 60, max: 5 },
        sendMagicLink: async ({ email, url }) => {
          // Link to our own page with a button, not straight to the API: mail scanners that
          // open links would otherwise use up the one-time token before the person clicks.
          const u = new URL(url);
          const page = new URL("/login/verify", u.origin);
          page.searchParams.set("token", u.searchParams.get("token") ?? "");
          for (const k of ["callbackURL", "newUserCallbackURL", "errorCallbackURL"]) {
            const v = u.searchParams.get(k);
            if (v) page.searchParams.set(k, v);
          }
          await sendEmail({ to: email, ...signInEmail(page.toString()) });
        },
      }),
      nextCookies(), // keep last
    ],
  });
}

type Auth = ReturnType<typeof create>;

declare global {
  var __tjbAuth: Auth | undefined;
}

export function auth(): Auth {
  if (!dbUrl) throw new Error("DATABASE_URL is not set");
  globalThis.__tjbAuth ??= create();
  return globalThis.__tjbAuth;
}

/** The signed-in user for this request, or null. */
export async function currentUser(headers: Headers) {
  if (!dbUrl) return null;
  const { ensureUserTables } = await import("./users");
  await ensureUserTables();
  const s = await auth().api.getSession({ headers });
  return s?.user ?? null;
}
