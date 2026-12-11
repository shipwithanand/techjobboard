"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FEATURES } from "@/lib/features";
import { useStore } from "@/lib/store";
import { ThemeToggle } from "./ThemeToggle";

const NAV = [
  { href: "/search", label: "Search" },
  { href: "/companies", label: "Companies" },
  { href: "/tracker", label: "Tracker" },
  { href: "/alerts", label: "Alerts" },
  ...(FEATURES.resumeMatch ? [{ href: "/resume", label: "Resume" }] : []),
];

export function Header() {
  const path = usePathname();
  const { saved, hydrated, authReady, user, signOut } = useStore();
  const count = Object.keys(saved).length;
  if (path === "/login") {
    return (
      <header className="wrap site-header">
        <div className="top">
          <Link href="/" className="logo" aria-label="TechJobBoard home"><span>tech</span>jobboard</Link>
          <ThemeToggle />
        </div>
      </header>
    );
  }
  return (
    <header className="wrap site-header">
      <div className="top">
        <Link href="/" className="logo" aria-label="TechJobBoard home">
          <span>tech</span>jobboard
        </Link>
        <div className="top-right">
          <nav aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={[path === n.href || path?.startsWith(`${n.href}/`) ? "on" : "", n.href === "/companies" ? "nav-co" : ""].join(" ").trim() || undefined} aria-current={path === n.href ? "page" : undefined}>
                {n.label}
                {n.href === "/tracker" && hydrated && count > 0 && <span className="n">{count}</span>}
              </Link>
            ))}
          </nav>
          <ThemeToggle />
          {hydrated && authReady &&
            (user ? (
              <AccountMenu email={user.email} name={user.name} onSignOut={signOut} />
            ) : (
              <Link href={`/login?next=${encodeURIComponent(path || "/search")}`} className="btn sm login-btn">Log in</Link>
            ))}
        </div>
      </div>
    </header>
  );
}

function AccountMenu({ email, name, onSignOut }: { email: string; name: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="acct" ref={ref}>
      <button className="avatar" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${email}`} title={email}>
        {(name || email)[0]?.toUpperCase() ?? "?"}
      </button>
      {open && (
        <div className="acct-menu" role="menu">
          <p className="acct-email">Signed in as <b>{email}</b></p>
          <Link href="/tracker" role="menuitem" onClick={() => setOpen(false)}>Your tracker</Link>
          <Link href="/alerts" role="menuitem" onClick={() => setOpen(false)}>Your alerts</Link>
          <Link href="/companies" role="menuitem" onClick={() => setOpen(false)}>Companies</Link>
          <button role="menuitem" onClick={() => { setOpen(false); onSignOut(); }}>Sign out</button>
        </div>
      )}
    </div>
  );
}
