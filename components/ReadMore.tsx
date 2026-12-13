"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Long text shown open but trimmed to a few screens' worth, with a fade and a button to see the rest.
 * Everything is in the HTML either way, so search engines and Ctrl+F still find it.
 */
export function ReadMore({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setLong(el.scrollHeight > el.clientHeight + 40);
  }, []);
  const cut = long && !open;
  return (
    <>
      <div ref={ref} className={`jd-desc ${cut ? "cut" : ""}`}>{children}</div>
      {long && (
        <button type="button" className="btn sm jd-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less ↑" : "Show the full description ↓"}
        </button>
      )}
    </>
  );
}
