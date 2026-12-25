"use client";

import { useSyncExternalStore } from "react";
import { WAKE_DETAIL, WAKE_HEADLINE, getWakeSnapshot, subscribeWake } from "@/lib/wake";
import { Spinner } from "./spinner";

const serverSnapshot = () => false;

export function WakeBanner() {
  const waking = useSyncExternalStore(
    subscribeWake,
    () => getWakeSnapshot().waking,
    serverSnapshot,
  );
  if (!waking) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4"
    >
      <div className="pointer-events-auto flex max-w-md items-start gap-3 rounded-sm border border-ink bg-surface px-4 py-3">
        <Spinner className="mt-1 h-4 w-4 shrink-0" />
        <div>
          <p className="font-serif text-[15px] leading-snug">{WAKE_HEADLINE}</p>
          <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{WAKE_DETAIL}</p>
        </div>
      </div>
    </div>
  );
}
