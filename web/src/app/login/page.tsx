import type { Metadata } from "next";
import { AuthView } from "@/components/auth-view";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return <AuthView mode="login" />;
}
