import type { Metadata } from "next";
import { NoTrackSwitch } from "@/components/NoTrackSwitch";

export const metadata: Metadata = { title: "Don't count my visits · TechJobBoard", robots: { index: false, follow: false } };

export default function NoTrackPage() {
  return <NoTrackSwitch />;
}
