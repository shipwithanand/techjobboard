"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { deviceSwitchedOff, setDeviceSwitchedOff } from "@/lib/no-track";

// Opening this page turns visitor counting off in this browser. One button turns it back on.
export function NoTrackSwitch() {
  const [off, setOff] = useState<boolean | null>(null);

  useEffect(() => {
    setDeviceSwitchedOff(true);
    setOff(deviceSwitchedOff());
  }, []);

  const toggle = () => {
    const next = !off;
    setDeviceSwitchedOff(next);
    setOff(next);
  };

  return (
    <section className="view job-page gone">
      <div className="box">
        <h1 className="dt">{off === null ? "One moment…" : off ? "Your visits aren't counted on this device" : "Your visits are counted on this device"}</h1>
        {off !== null && (
          <p className="c">
            {off
              ? "Page views, speed and clicks from this browser are left out of the site's numbers. Do this once on each phone, computer and browser you use. Private windows and cleared browser data need it again."
              : "This browser counts like any other visitor again. Opening this page turns counting off."}
          </p>
        )}
        <div className="acts">
          <Link href="/" className="btn p">Go to home</Link>
          {off !== null && (
            <button type="button" className="btn" onClick={toggle}>
              {off ? "Count my visits again" : "Stop counting my visits"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
