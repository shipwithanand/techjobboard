"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}

/** Side sheet that slides in from the right; full screen on phones. */
export function Sheet({ open, onClose, label, children }: Props) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    ref.current?.querySelector<HTMLElement>(".x")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  return (
    <>
      <div className={`scrim ${open ? "on" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside ref={ref} className={`sheet ${open ? "on" : ""}`} aria-label={label} aria-hidden={!open} role="dialog" aria-modal="true" inert={!open}>
        {children}
      </aside>
    </>
  );
}
