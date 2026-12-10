"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { useStore } from "@/lib/store";

type Mode = "login" | "signup";

const PERKS = [
  { icon: "♥", color: "var(--pink)", text: "Save jobs with one tap" },
  { icon: "▦", color: "var(--sun)", text: "Track every application on one board" },
  { icon: "🔔", color: "var(--mint)", text: "Instant or daily alerts for new matches" },
  { icon: "⇄", color: "var(--lil)", text: "Same list on your phone and laptop" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function GoogleG() {
  return (
    <svg className="google-g" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.6 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.4-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Where to go after signing in: ?next=/path on this site, else search. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/search";
}

const ERRORS: Record<string, string> = {
  INVALID_TOKEN: "That sign-in link has already been used or is not valid. Ask for a new one below.",
  EXPIRED_TOKEN: "That sign-in link has expired (links last 15 minutes). Ask for a new one below.",
  ATTEMPTS_EXCEEDED: "That sign-in link has already been used. Ask for a new one below.",
  access_denied: "Google sign-in was cancelled.",
};

export function LoginView({ googleEnabled }: { googleEnabled: boolean }) {
  const { user, hydrated, authReady, signOut } = useStore();
  const [mode, setMode] = useState<Mode>("signup");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState<"" | "email" | "google">("");

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    // ?mode=login opens the Log in tab (e.g. from the alerts prompt).
    if (p.get("mode") === "login") setMode("login");
    const err = p.get("error");
    if (err) setError(ERRORS[err] ?? "Sign-in didn't work. Please try again.");
  }, []);

  /** Back to this page with the same ?next, to show an error. */
  const errorURL = () => {
    const u = new URL(window.location.href);
    u.searchParams.delete("error");
    return u.pathname + u.search;
  };

  const google = async () => {
    setError("");
    setBusy("google");
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: nextPath(), errorCallbackURL: errorURL() });
    if (error) {
      setBusy("");
      setError(error.message || "Google sign-in isn't working right now. Try the email link instead.");
    }
  };

  const sendLink = async (e: FormEvent) => {
    e.preventDefault();
    const v = email.trim().toLowerCase();
    if (!EMAIL_RE.test(v)) {
      setError("That email doesn't look right. Check for typos.");
      return;
    }
    setError("");
    setBusy("email");
    const { error } = await authClient.signIn.magicLink({ email: v, callbackURL: nextPath(), errorCallbackURL: errorURL() });
    setBusy("");
    if (error) {
      setError(
        error.status === 429
          ? "Too many tries. Wait a minute, then ask again."
          : "We couldn't send the email just now. Please try again in a minute.",
      );
      return;
    }
    setSentTo(v);
  };

  const resend = async () => {
    setBusy("email");
    const { error } = await authClient.signIn.magicLink({ email: sentTo, callbackURL: nextPath(), errorCallbackURL: errorURL() });
    setBusy("");
    setError(error ? (error.status === 429 ? "Too many tries. Wait a minute, then resend." : "We couldn't send the email. Try again in a minute.") : "");
  };

  return (
    <section className="auth">
      <div className="auth-pitch">
        <h1>Browsing is free and open. An account just remembers things for you.</h1>
        <ul className="perks">
          {PERKS.map((p) => (
            <li key={p.text}>
              <span className="ic" style={{ background: p.color }} aria-hidden="true">{p.icon}</span>
              {p.text}
            </li>
          ))}
        </ul>
        <div className="no-account">
          <b>Just looking?</b> You don&apos;t need an account to search or read any job.{" "}
          <Link href="/search" className="lnk" style={{ padding: 0 }}>Search jobs →</Link>
        </div>
      </div>

      <div className="auth-card">
        {!hydrated || !authReady ? (
          <div className="sent" aria-busy="true"><p className="c">Loading…</p></div>
        ) : user ? (
          <div className="sent">
            <div className="mail" aria-hidden="true">👋</div>
            <h2>You&apos;re signed in</h2>
            <p className="c">as {user.email}</p>
            <div className="acts center">
              <Link href="/tracker" className="btn p">Go to your tracker</Link>
              <Link href="/search" className="btn">Search jobs</Link>
            </div>
            <p className="fine">
              Not you? <button className="lnk" style={{ padding: 0 }} onClick={signOut}>Sign out</button>
            </p>
          </div>
        ) : sentTo ? (
          <div className="sent">
            <div className="mail" aria-hidden="true">✉️</div>
            <h2>Check your inbox</h2>
            <p className="c">
              We sent a sign-in link to <b style={{ color: "var(--ink)" }}>{sentTo}</b>. It works once, for 15 minutes. No password needed.
            </p>
            <p className="c" style={{ fontSize: ".875rem" }}>Can&apos;t find it? Check spam or promotions. It comes from TechJobBoard.</p>
            {error && <p className="err" role="alert">{error}</p>}
            <p className="fine">
              Wrong email?{" "}
              <button className="lnk" style={{ padding: 0 }} onClick={() => { setSentTo(""); setError(""); }}>Use a different one</button>
              {" · "}
              <button className="lnk" style={{ padding: 0 }} disabled={busy === "email"} onClick={resend}>
                {busy === "email" ? "Sending…" : "Resend"}
              </button>
            </p>
          </div>
        ) : (
          <>
            <h2>{mode === "signup" ? "Create your free account" : "Welcome back"}</h2>
            <p className="c" style={{ margin: 0 }}>
              {mode === "signup" ? "Takes 10 seconds. No password. We never post or share anything." : "Log in to see your saved jobs and alerts."}
            </p>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>Sign up</button>
              <button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>Log in</button>
            </div>

            {googleEnabled && (
              <>
                <button className="btn wide" onClick={google} disabled={!!busy}>
                  <GoogleG />
                  {busy === "google" ? "Opening Google…" : "Continue with Google"}
                </button>
                <div className="or">or with email</div>
              </>
            )}

            <form onSubmit={sendLink} noValidate>
              <label className="field-label" htmlFor="em">Email</label>
              <input
                id="em"
                className="inp"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "em-err" : undefined}
              />
              {error && <p className="err" id="em-err" role="alert">{error}</p>}
              <button type="submit" className="btn p wide" disabled={!!busy}>
                {busy === "email" ? "Sending…" : mode === "signup" ? "Email me a sign-up link" : "Email me a log-in link"}
              </button>
            </form>

            <p className="fine">
              {mode === "signup" ? "Already have an account? The same link logs you in." : "New here? The same link creates your free account."}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
