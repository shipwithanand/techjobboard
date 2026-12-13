"use client";
// The visitor's home state for "Near me": the one they picked, else the one Vercel reads from
// their IP address. Kept in this browser only.
import { useCallback, useEffect, useState } from "react";
import type { NearResult } from "./server/near";
import { isStateCode } from "./us-states";

const PICKED_KEY = "tjb-home-state"; // a state code, or "none" for "don't show jobs near me"
const GEO_KEY = "tjb-geo-state"; // what /api/near said this visit, so we ask once per tab

let geo: Promise<string> | null = null;
function detect(): Promise<string> {
  try {
    const cached = sessionStorage.getItem(GEO_KEY);
    if (cached !== null) return Promise.resolve(cached);
  } catch {}
  geo ??= fetch("/api/near")
    .then((r) => (r.ok ? r.json() : { state: "" }))
    .then((d: { state?: string }) => {
      const s = isStateCode(d.state) ? d.state : "";
      try {
        sessionStorage.setItem(GEO_KEY, s);
      } catch {}
      return s;
    })
    .catch(() => "");
  return geo;
}

export function useHomeState() {
  const [state, setState] = useState("");
  const [detected, setDetected] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    let picked: string | null = null;
    try {
      picked = localStorage.getItem(PICKED_KEY);
    } catch {}
    detect().then((d) => {
      if (!live) return;
      setDetected(d);
      setState(picked === "none" ? "" : isStateCode(picked) ? picked : d);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  /** A state code, or "" to stop showing jobs near me. */
  const choose = useCallback((s: string) => {
    try {
      localStorage.setItem(PICKED_KEY, s || "none");
    } catch {}
    setState(s);
  }, []);
  return { state, detected, ready, choose };
}

const cache = new Map<string, Promise<NearResult | null>>();
/** Newest jobs, top cities and per-state counts for a state (CDN-cached on the server). */
export function fetchNear(state: string): Promise<NearResult | null> {
  if (!cache.has(state))
    cache.set(
      state,
      fetch(`/api/near?state=${state}`)
        .then((r) => (r.ok ? (r.json() as Promise<NearResult>) : null))
        .catch(() => null),
    );
  return cache.get(state)!;
}
