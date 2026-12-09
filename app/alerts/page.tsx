import type { Metadata } from "next";
import { AlertsList } from "@/components/AlertsList";

export const metadata: Metadata = { title: "Alerts · TechJobBoard" };

export default function AlertsPage() {
  return <AlertsList />;
}
