"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Refresh the scores and countdowns together when the server's China day ends. */
export function LadderDayRefresh({ dayEndsAt }: { dayEndsAt: number }) {
  const router = useRouter();
  useEffect(() => {
    let requested = false;
    function refreshIfDue() {
      if (!requested && !document.hidden && navigator.onLine && Date.now() >= dayEndsAt) {
        requested = true;
        router.refresh();
      }
    }
    const timer = window.setTimeout(refreshIfDue, Math.max(0, dayEndsAt - Date.now()) + 100);
    document.addEventListener("visibilitychange", refreshIfDue);
    window.addEventListener("pageshow", refreshIfDue);
    window.addEventListener("online", refreshIfDue);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshIfDue);
      window.removeEventListener("pageshow", refreshIfDue);
      window.removeEventListener("online", refreshIfDue);
    };
  }, [dayEndsAt, router]);
  return null;
}
