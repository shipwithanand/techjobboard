"use client";

import { useEffect, useState } from "react";

const safePath = (p: string | null) => (p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") ? p : null);

/**
 * The page the sign-in email links to. Its button finishes sign-in. A separate step, because
 * mail scanners open links in emails, and opening the API link directly would use up the token.
 */
export function VerifyView() {
  const [href, setHref] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const token = p.get("token");
    if (!token) return;
    const next = safePath(p.get("callbackURL")) ?? "/search";
    const u = new URLSearchParams({ token, callbackURL: next });
    const newUser = safePath(p.get("newUserCallbackURL"));
    if (newUser) u.set("newUserCallbackURL", newUser);
    u.set("errorCallbackURL", safePath(p.get("errorCallbackURL")) ?? `/login?next=${encodeURIComponent(next)}`);
    setHref(`/api/auth/magic-link/verify?${u}`);
  }, []);

  return (
    <section className="auth" style={{ gridTemplateColumns: "1fr", maxWidth: 480, margin: "0 auto" }}>
      <div className="auth-card">
        <div className="sent">
          <div className="mail" aria-hidden="true">🔑</div>
          <h2>Finish signing in</h2>
          <p className="c">One tap and you&apos;re in. Your saved jobs and alerts will be on every device you sign in on.</p>
          {href ? (
            <a href={href} className="btn p wide" onClick={() => setBusy(true)} aria-disabled={busy}>
              {busy ? "Signing in…" : "Sign in to TechJobBoard"}
            </a>
          ) : (
            <p className="err">This link is missing its code. Ask for a new one on the <a href="/login" className="lnk" style={{ padding: 0 }}>log-in page</a>.</p>
          )}
        </div>
      </div>
    </section>
  );
}
