import type { Metadata } from "next";
import { Newsreader, IBM_Plex_Mono } from "next/font/google";
import { WakeBanner } from "@/components/wake-banner";
import "./globals.css";

const serif = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-serif",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: {
    default: "Margin",
    template: "%s — Margin",
  },
  description:
    "A private document workspace: upload PDFs and ask questions with page-level citations.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`h-full ${serif.variable} ${mono.variable}`}>
      <body className="flex min-h-full flex-col antialiased">
        {children}
        <WakeBanner />
      </body>
    </html>
  );
}
