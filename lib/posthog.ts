"use client";

import type { PostHog } from "posthog-js";

// PostHog (optional): on only when NEXT_PUBLIC_POSTHOG_KEY is set. Loaded lazily so the site
// downloads nothing extra without it. Cookieless: persistence "memory" keeps no cookies or local
// storage, so no consent banner is needed. No session recordings, no surveys, nobody identified.
const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;

export const posthogReady: Promise<PostHog> | null =
  key && typeof window !== "undefined"
    ? import("posthog-js").then(({ default: posthog }) => {
        posthog.init(key, {
          // Through our own domain (rewrite in next.config.ts), so ad blockers don't drop events.
          api_host: "/ingest",
          ui_host: (process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").includes("eu.") ? "https://eu.posthog.com" : "https://us.posthog.com",
          persistence: "memory",
          person_profiles: "identified_only",
          capture_pageview: "history_change",
          capture_pageleave: true,
          autocapture: true,
          disable_session_recording: true,
          disable_surveys: true,
        });
        return posthog;
      })
    : null;
