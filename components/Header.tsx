"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FEATURES } from "@/lib/features";
import { useStore } from "@/lib/store";

const NAV = [
  { href: "/search", label: "Search" },
  { href: "/tracker", label: "Tracker" },
  { href: "/alerts", label: "Alerts" },
  ...(FEATURES.resumeMatch ? [{ href: "/resume", label: "Resume" }] : []),
];

export function Header() {
  const path = usePathname();
  const { saved, hydrated, user, signOut } = useStore();
  const count = Object.keys(saved).length;
  if (path === "/login") {
    return (
      <header className="wrap site-header">
        <div className="top">
          <Link href="/" className="logo" aria-label="TechJobBoard home"><span>tech</span>jobboard</Link>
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
              <Link key={n.href} href={n.href} className={path === n.href ? "on" : ""} aria-current={path === n.href ? "page" : undefined}>
                {n.label}
                {n.href === "/tracker" && hydrated && count > 0 && <span className="n">{count}</span>}
              </Link>
            ))}
          </nav>
          {hydrated &&
            (user ? (
              <button className="avatar" onClick={signOut} title={`Signed in as ${user.email}. Click to sign out.`} aria-label={`Signed in as ${user.email}. Sign out`}>
                {user.name[0]?.toUpperCase() ?? "?"}
              </button>
            ) : (
              <Link href="/login" className="btn sm login-btn">Log in</Link>
            ))}
        </div>
      </div>
    </header>
  );
}
