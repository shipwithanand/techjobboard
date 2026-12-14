import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FEATURES } from "@/lib/features";
import { ProfileView } from "@/components/ProfileView";

export const metadata: Metadata = { title: "Your matching profile · TechJobBoard", robots: { index: false } };

export default function ProfilePage() {
  if (!FEATURES.aiMatch) notFound();
  return <ProfileView />;
}
