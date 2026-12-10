"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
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

export function LoginView() {
  const router = useRouter();
  const { signIn, user, hydrated, showToast } = useStore();
  const [mode, setMode] = useState<Mode>("signup");
  // ?mode=login opens the Log in tab (e.g. from the alerts prompt).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("mode") === "login") setMode("login");
  }, []);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  const finish = (u: Parameters<typeof signIn>[0]) => {
    signIn(u);
    const next = new URLSearchParams(window.location.search).get("next") ?? "";
    router.push(next.startsWith("/") && !next.startsWith("//") ? next : "/search");
  };

  const sendLink = (e: FormEvent) => {
    e.preventDefault();
    const v = email.trim();
    if (!EMAIL_RE.test(v)) {
      setError("That email doesn't look right. Check for typos.");
      return;
    }
    setError("");
    // Mock: a real app would call the auth API here to email a one-time link.
    setSentTo(v);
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
        {hydrated && user ? (
          <div className="sent">
            <div className="mail" aria-hidden="true">👋</div>
            <h2>You&apos;re signed in</h2>
            <p className="c">as {user.email}</p>
            <div className="acts center">
              <Link href="/tracker" className="btn p">Go to your tracker</Link>
              <Link href="/search" className="btn">Search jobs</Link>
            </div>
          </div>
        ) : sentTo ? (
          <div className="sent">
            <div className="mail" aria-hidden="true">✉️</div>
            <h2>Check your inbox</h2>
            <p className="c">
              We sent a sign-in link to <b style={{ color: "var(--ink)" }}>{sentTo}</b>. It works for 15 minutes. No password needed.
            </p>
            <button className="btn p wide" onClick={() => finish({ email: sentTo, name: sentTo, provider: "email" })}>
              Open the magic link (demo)
            </button>
            <p className="fine">
              Wrong email?{" "}
              <button className="lnk" style={{ padding: 0 }} onClick={() => setSentTo("")}>Use a different one</button>
              {" · "}
              <button className="lnk" style={{ padding: 0 }} onClick={() => showToast(`Sent another link to ${sentTo}`)}>Resend</button>
            </p>
          </div>
        ) : (
          <>
            <h2>{mode === "signup" ? "Create your free account" : "Welcome back"}</h2>
            <p className="c" style={{ margin: 0 }}>
              {mode === "signup" ? "Takes 10 seconds. We never post or share anything." : "Log in to see your saved jobs and alerts."}
            </p>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>Sign up</button>
              <button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>Log in</button>
            </div>

            <button className="btn wide" onClick={() => finish({ email: "you@gmail.com", name: "You", provider: "google" })}>
              <GoogleG />
              Continue with Google
            </button>

            <div className="or">or with email</div>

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
              {error && <p className="err" id="em-err">{error}</p>}
              <button type="submit" className="btn p wide">
                {mode === "signup" ? "Email me a sign-up link" : "Email me a log-in link"}
              </button>
            </form>

            <p className="fine">
              By continuing you agree to our Terms and Privacy Policy. Sign-in is a demo for now: no emails are sent.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
