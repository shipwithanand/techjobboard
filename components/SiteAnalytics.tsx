"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { analyticsOff, pageViewBurst } from "@/lib/no-track";

// Vercel Web Analytics (cookieless visitor + page view counts) and Speed Insights (real-user page
// speed). Both only send data on Vercel deployments. Each event is dropped when this visit
// shouldn't be counted: the owner's devices, automated browsers, crawlers, preview deployments,
// and page views past a burst no person makes (lib/no-track.ts).
export function SiteAnalytics() {
  return (
    <>
      <Analytics beforeSend={(e) => (analyticsOff() || pageViewBurst() ? null : e)} />
      {/* Hobby plan: 10k Speed Insights events per rolling 30 days, then collection pauses 14+ days. Sample half of visits to stretch it. */}
      <SpeedInsights sampleRate={0.5} beforeSend={(e) => (analyticsOff() ? null : e)} />
    </>
  );
}
