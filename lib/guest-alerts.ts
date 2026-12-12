"use client";

// Alerts made with only an email address. This browser remembers each one (with the signed key
// the server gave it) so the Alerts tab can list, change and delete them without an account.
import { useCallback, useEffect, useState } from "react";
import { emptyFilters } from "./filters";
import type { AlertFrequency, Filters } from "./types";

export type GuestStatus = "pending" | "on" | "off";
export interface GuestAlert {
  id: string;
  key: string;
  email: string;
  name: string;
  filters: Filters;
  frequency: AlertFrequency;
  status: GuestStatus;
}

const KEY = "tjb-guest-alerts";
const EMAIL_KEY = "tjb-alert-email";
const EVENT = "tjb-guest-alerts";

export function readGuestAlerts(): GuestAlert[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.map((a: GuestAlert) => ({ ...a, filters: { ...emptyFilters(), ...a.filters } })) : [];
  } catch {
    return [];
  }
}

function write(list: GuestAlert[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export const lastAlertEmail = () => {
  try {
    return localStorage.getItem(EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
};

async function call(body: Record<string, unknown>) {
  const r = await fetch("/api/guest-alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

/** Save a search for an email address. */
export async function createGuestAlert(input: { email: string; name: string; filters: Filters; frequency: AlertFrequency; website?: string }): Promise<{ alert: GuestAlert; emailed: boolean; created: boolean }> {
  const data = await call({ op: "create", ...input });
  const alert = data.alert as GuestAlert;
  write([alert, ...readGuestAlerts().filter((a) => a.id !== alert.id)]);
  try {
    localStorage.setItem(EMAIL_KEY, alert.email);
  } catch {}
  return { alert, emailed: !!data.emailed, created: !!data.created };
}

/** This browser's email-only alerts, refreshed from the server on load. */
export function useGuestAlerts(enabled = true) {
  const [list, setList] = useState<GuestAlert[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const sync = () => setList(readGuestAlerts());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // Ask the server for each alert's current state (confirmed yet? paused from an email?).
  // Alerts deleted elsewhere drop off the list.
  useEffect(() => {
    if (!enabled) return;
    const mine = readGuestAlerts();
    if (!mine.length) {
      setLoaded(true);
      return;
    }
    call({ op: "status", alerts: mine.map((a) => ({ id: a.id, key: a.key })) })
      .then((d: { alerts: GuestAlert[] }) => write(d.alerts))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [enabled]);

  const update = useCallback(async (a: GuestAlert, frequency: AlertFrequency) => {
    await call({ op: "update", id: a.id, key: a.key, frequency });
    write(readGuestAlerts().map((x) => (x.id === a.id ? { ...x, frequency, status: x.status === "pending" ? "pending" : frequency === "Off" ? "off" : "on" } : x)));
  }, []);

  const remove = useCallback(async (a: GuestAlert) => {
    await call({ op: "delete", id: a.id, key: a.key });
    write(readGuestAlerts().filter((x) => x.id !== a.id));
  }, []);

  return { list, loaded, update, remove };
}
