import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Nunito } from "next/font/google";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { Header } from "@/components/Header";
import { InlineScript } from "@/components/InlineScript";
import { Toast } from "@/components/Toast";
import { Feedback } from "@/components/Feedback";
import { StoreProvider } from "@/lib/store";
import { THEME_COLOR, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["600", "700", "800", "900"], variable: "--font-nunito", display: "swap" });

export const metadata: Metadata = {
  title: "TechJobBoard · Tech jobs straight from the company",
  description: "Free tech job search. Every job comes straight from the employer's hiring system, checked live.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={nunito.variable} data-theme="light" suppressHydrationWarning>
      <head>
        {/* Sets light or dark before the first paint, so there is no flash of the wrong theme. */}
        <InlineScript html={THEME_SCRIPT} />
      </head>
      <body>
        <StoreProvider>
          <AnnouncementBar />
          <Header />
          <main className="wrap">{children}</main>
          <Toast />
          <Feedback />
        </StoreProvider>
        {/* Vercel Web Analytics (cookieless visitor + page view counts) and Speed Insights (real-user page speed). Both only send data on Vercel deployments. */}
        <Analytics />
        {/* Hobby plan: 10k Speed Insights events per rolling 30 days, then collection pauses 14+ days. Sample half of visits to stretch it. */}
        <SpeedInsights sampleRate={0.5} />
      </body>
    </html>
  );
}
