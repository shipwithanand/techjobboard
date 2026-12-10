import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { Header } from "@/components/Header";
import { Toast } from "@/components/Toast";
import { StoreProvider } from "@/lib/store";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["600", "700", "800", "900"], variable: "--font-nunito", display: "swap" });

export const metadata: Metadata = {
  title: "TechJobBoard · Tech jobs straight from the company",
  description: "Free tech job search. Every job comes straight from the employer's hiring system, checked live.",
};

export const viewport: Viewport = {
  themeColor: "#fff7ec",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={nunito.variable}>
      <body>
        <StoreProvider>
          <AnnouncementBar />
          <Header />
          <main className="wrap">{children}</main>
          <Toast />
        </StoreProvider>
      </body>
    </html>
  );
}
