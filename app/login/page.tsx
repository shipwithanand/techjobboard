import type { Metadata } from "next";
import { LoginView } from "@/components/LoginView";
import { googleEnabled } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Log in or sign up · TechJobBoard", robots: { index: false } };

export default function LoginPage() {
  return <LoginView googleEnabled={googleEnabled} />;
}
