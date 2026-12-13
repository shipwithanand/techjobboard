import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { ANNOUNCEMENT_SCRIPT } from "@/lib/announcement";
import { Header } from "@/components/Header";
import { SiteFooter } from "@/components/SiteFooter";
import { InlineScript } from "@/components/InlineScript";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { Toast } from "@/components/Toast";
import { Feedback } from "@/components/Feedback";
import { siteUrl } from "@/lib/server/site";
import { StoreProvider } from "@/lib/store";
import { THEME_COLOR, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["600", "700", "800", "900"], variable: "--font-nunito", display: "swap" });

const TITLE = "TechJobBoard · Tech jobs straight from the company";
const DESCRIPTION = "Free tech job search. Every job comes straight from the employer's hiring system, checked live.";

export const metadata: Metadata = {
  // Lets pages give relative canonical and image URLs.
  metadataBase: new URL(siteUrl()),
  title: TITLE,
  description: DESCRIPTION,
  // Pages with their own title or description replace these; the share picture comes from opengraph-image files.
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "TechJobBoard", type: "website" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: THEME_COLOR.light, // light by default; ThemeToggle switches it for Dark
  colorScheme: "light", // dark only when picked in the theme menu (THEME_SCRIPT sets it)
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={nunito.variable} data-theme="light" suppressHydrationWarning>
      <head>
        {/* Sets light or dark before the first paint, so there is no flash of the wrong theme. */}
        <InlineScript html={THEME_SCRIPT} />
        <InlineScript html={ANNOUNCEMENT_SCRIPT} />
      </head>
      <body>
        <StoreProvider>
          <AnnouncementBar />
          <Header />
          <main className="wrap">{children}</main>
          <SiteFooter />
          <Toast />
          <Feedback />
        </StoreProvider>
        <SiteAnalytics />
      </body>
    </html>
  );
}
