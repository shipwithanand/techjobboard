import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FEATURES } from "@/lib/features";
import { ResumeView } from "@/components/ResumeView";

export const metadata: Metadata = { title: "Your resume and match · TechJobBoard" };

export default function ResumePage() {
  if (!FEATURES.resumeMatch) notFound();
  return <ResumeView />;
}
