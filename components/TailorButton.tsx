"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { FEATURES } from "@/lib/features";
import { useStore } from "@/lib/store";
import type { Job } from "@/lib/types";

const TailorModal = dynamic(() => import("./TailorModal").then((m) => m.TailorModal), { ssr: false });

/** "Tailor my resume" (FEATURES.resumeTailor). Signed out, it goes to log in and back. */
export function TailorButton({ job, label = "✦ Tailor my resume for this job", className = "btn sm tailor-cta" }: { job: Job; label?: string; className?: string }) {
  const { user, authReady } = useStore();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (!FEATURES.resumeTailor || job.closed || job.id <= 0) return null;
  if (authReady && !user) {
    return <Link href={`/login?next=${encodeURIComponent(path || "/")}`} className={className}>{label}</Link>;
  }
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} disabled={!authReady}>{label}</button>
      {open && <TailorModal job={job} onClose={() => setOpen(false)} />}
    </>
  );
}
