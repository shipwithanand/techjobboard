import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FEATURES } from "@/lib/features";
import { ForYouView } from "@/components/ForYouView";

export const metadata: Metadata = { title: "Your top matches · TechJobBoard", robots: { index: false } };

export default function ForYouPage() {
  if (!FEATURES.aiMatch) notFound();
  return <ForYouView />;
}
