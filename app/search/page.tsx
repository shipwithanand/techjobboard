import type { Metadata } from "next";
import { SearchView } from "@/components/SearchView";

export const metadata: Metadata = { title: "Search tech jobs · TechJobBoard" };

export default function SearchPage() {
  return <SearchView />;
}
