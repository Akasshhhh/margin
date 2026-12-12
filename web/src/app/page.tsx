import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Workspace } from "@/components/workspace";

export const metadata: Metadata = {
  title: "Workspace",
};

export default function WorkspacePage() {
  return (
    <AppShell>
      <Workspace />
    </AppShell>
  );
}
