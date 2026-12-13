"use client";

import { useEffect, useRef, useState } from "react";
import { applyTheme, readThemeChoice, THEME_KEY, resolveTheme, saveThemeChoice, type ThemeChoice } from "@/lib/theme";

const svg = (children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const SUN = svg(<><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>);
const MOON = svg(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />);
const AUTO = svg(<><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor" /></>);

const OPTIONS: { value: ThemeChoice; icon: React.ReactNode; label: string }[] = [
  { value: "light", icon: SUN, label: "Light" },
  { value: "dark", icon: MOON, label: "Dark" },
  { value: "system", icon: AUTO, label: "Match system" },
];

/** Header button with a small menu: Light (the default), Dark or Match system. */
export function ThemeToggle() {
  // null until mounted: the server can't know the choice, so the button shows a neutral icon first.
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const c = readThemeChoice();
    setChoice(c);
    applyTheme(resolveTheme(c)); // also sets the browser bar colour for a saved Dark choice
  }, []);

  // Follow the system setting live while "Match system" is on.
  useEffect(() => {
    if (choice !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => applyTheme(mq.matches ? "dark" : "light");
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [choice]);

  // Another tab changed the theme.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== THEME_KEY) return;
      const c = readThemeChoice();
      setChoice(c);
      applyTheme(resolveTheme(c));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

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

  const pick = (c: ThemeChoice) => {
    saveThemeChoice(c);
    setChoice(c);
    applyTheme(resolveTheme(c));
    setOpen(false);
  };

  const current = OPTIONS.find((o) => o.value === choice);
  return (
    <div className="acct theme" ref={ref}>
      <button
        className="theme-btn"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Theme: ${current?.label ?? "Light"}`}
        title="Light or dark"
      >
        {current?.icon ?? SUN}
      </button>
      {open && (
        <div className="acct-menu theme-menu" role="menu">
          <p className="acct-email">Theme</p>
          {OPTIONS.map((o) => (
            <button key={o.value} role="menuitemradio" aria-checked={choice === o.value} className={choice === o.value ? "on" : ""} onClick={() => pick(o.value)}>
              <span className="theme-ic" aria-hidden="true">{o.icon}</span>
              {o.label}
              {choice === o.value && <span className="theme-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
