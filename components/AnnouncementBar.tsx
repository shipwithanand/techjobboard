"use client";

import { useEffect, useState } from "react";
import { ANNOUNCEMENT } from "@/lib/announcement";

const KEY = "tjb:announcement-dismissed";

export function AnnouncementBar() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!ANNOUNCEMENT.show) return;
    try {
      if (localStorage.getItem(KEY) !== ANNOUNCEMENT.id) setOpen(true);
    } catch {
      setOpen(true);
    }
  }, []);

  if (!open) return null;

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(KEY, ANNOUNCEMENT.id);
    } catch {}
  };

  return (
    <div className="announce" role="region" aria-label="Announcement">
      <div className="wrap announce-in">
        <span className="announce-tag">{ANNOUNCEMENT.label}</span>
        <p>{ANNOUNCEMENT.message}</p>
        <button className="announce-x" onClick={close} aria-label="Dismiss announcement">×</button>
      </div>
    </div>
  );
}
