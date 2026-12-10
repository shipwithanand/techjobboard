"use client";

/**
 * A <script> that runs once, during the first HTML parse (before paint). On the client React
 * renders it inert (text/plain), which avoids the "script tag while rendering" warning.
 * See node_modules/next/dist/docs/app/guides/preventing-flash-before-hydration.md
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
