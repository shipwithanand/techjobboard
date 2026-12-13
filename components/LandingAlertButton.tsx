"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import type { Filters } from "@/lib/types";
import { EmailAlertModal } from "./EmailAlertModal";

/** "Email me new jobs" on landing and company pages: saves the page's search as an alert without a trip to /search. */
export function LandingAlertButton({ name, filters, next, className = "btn p", label = "Email me new jobs" }: { name: string; filters: Filters; next: string; className?: string; label?: string }) {
  const { user, addAlert } = useStore();
  const [pending, setPending] = useState<{ name: string; filters: Filters } | null>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => (user ? addAlert(name, filters) : setPending({ name, filters }))}>
        🔔 {label}
      </button>
      <EmailAlertModal pending={pending} onClose={() => setPending(null)} next={next} />
    </>
  );
}
