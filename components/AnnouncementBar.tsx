"use client";

import { useEffect, useState } from "react";
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY } from "@/lib/announcement";

// Rendered on the server so it takes its space from the first paint. People who closed it get the
// "announce-off" class on <html> from ANNOUNCEMENT_SCRIPT before paint, which hides it with CSS.
export function AnnouncementBar() {
  const [open, setOpen] = useState<boolean>(ANNOUNCEMENT.show);

  useEffect(() => {
    if (!ANNOUNCEMENT.show) return;
    try {
      if (localStorage.getItem(ANNOUNCEMENT_KEY) === ANNOUNCEMENT.id) setOpen(false);
    } catch {}
  }, []);

  if (!open) return null;

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(ANNOUNCEMENT_KEY, ANNOUNCEMENT.id);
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
