// Light / dark theme. The choice is kept in this browser only (like the Cards/List view choice).
export type ThemeChoice = "light" | "dark" | "system";

export const THEME_KEY = "tjb-theme";

/** Browser bar colour for each theme (matches --bg in app/globals.css). */
export const THEME_COLOR = { light: "#fff7ec", dark: "#1a1724" } as const;

/**
 * Runs in <head> before the first paint so the page never flashes the wrong theme.
 * Sets <html data-theme="light|dark"> from the saved choice. Light unless the person picked
 * Dark, or picked "Match system" and their device is dark.
 */
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem("${THEME_KEY}");var d=c==="dark"||(c==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.setAttribute("data-theme",d?"dark":"light");r.style.colorScheme=d?"dark":"light"}catch(e){}})()`;

export function readThemeChoice(): ThemeChoice {
  try {
    const c = localStorage.getItem(THEME_KEY);
    if (c === "dark" || c === "system") return c;
  } catch {}
  return "light"; // the default for everyone until they pick something else
}

export function resolveTheme(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Put a theme on the page now, and update the browser bar colour to match. */
export function applyTheme(theme: "light" | "dark") {
  const r = document.documentElement;
  r.setAttribute("data-theme", theme);
  r.style.colorScheme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLOR[theme]));
}

export function saveThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "light") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {}
}
