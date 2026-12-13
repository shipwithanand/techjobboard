import type { Metadata } from "next";
import { SearchView } from "@/components/SearchView";

// Filters live in the URL (?q=, ?company=...) and results load in the browser, so every filtered
// address points Google at plain /search instead of being crawled as its own thin page.
export const metadata: Metadata = {
  title: "Search tech jobs · TechJobBoard",
  alternates: { canonical: "/search" },
  openGraph: { title: "Search tech jobs · TechJobBoard", url: "/search" },
  twitter: { title: "Search tech jobs · TechJobBoard" },
};

export default function SearchPage() {
  return <SearchView />;
}
