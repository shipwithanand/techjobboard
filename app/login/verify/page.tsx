import type { Metadata } from "next";
import { VerifyView } from "@/components/VerifyView";

export const metadata: Metadata = { title: "Sign in · TechJobBoard", robots: { index: false }, referrer: "no-referrer" };

export default function VerifyPage() {
  return <VerifyView />;
}
