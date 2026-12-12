import { redirect } from "next/navigation";

// Old links keep working: the workspace is a single pane now.
export default function ChatRedirect() {
  redirect("/");
}
