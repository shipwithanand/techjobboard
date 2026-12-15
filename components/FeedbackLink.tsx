"use client";

/** Opens the site's feedback form (components/Feedback.tsx) on "Something's wrong". */
export function FeedbackLink({ children }: { children: React.ReactNode }) {
  return (
    <button type="button" className="linkish" onClick={() => window.dispatchEvent(new CustomEvent("tjb:feedback", { detail: { kind: "problem" } }))}>
      {children}
    </button>
  );
}
