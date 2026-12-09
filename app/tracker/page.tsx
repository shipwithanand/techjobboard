import type { Metadata } from "next";
import { TrackerBoard } from "@/components/TrackerBoard";

export const metadata: Metadata = { title: "Tracker · TechJobBoard" };

export default function TrackerPage() {
  return <TrackerBoard />;
}
