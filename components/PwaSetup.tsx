"use client";

import { useEffect, useSyncExternalStore } from "react";

// App-install plumbing, mounted once in the root layout:
//   - registers /sw.js (production only, so dev reloads stay predictable)
//   - catches Chrome's `beforeinstallprompt` as soon as it fires — usually on
//     the first page load, long before anyone opens the install guide — and
//     keeps it so the guide's Install button can show the prompt later.

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Hold Chrome's mini-infobar back; the guide offers the prompt instead.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    emit();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True when Chrome has an install prompt ready to show. */
export function useCanPromptInstall(): boolean {
  return useSyncExternalStore(subscribe, () => deferred !== null, () => false);
}

/** True once the app was installed during this visit. */
export function useJustInstalled(): boolean {
  return useSyncExternalStore(subscribe, () => installed, () => false);
}

/** Shows Chrome's install prompt. Resolves to whether the player accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  // A prompt can only be shown once; Chrome fires a fresh event if it's dismissed.
  deferred = null;
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === "accepted";
}

const standaloneQuery = "(display-mode: standalone)";

function readStandalone(): boolean {
  return (
    window.matchMedia(standaloneQuery).matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** True when the site is running as the installed home-screen app. */
export function useIsStandalone(): boolean {
  return useSyncExternalStore(
    (l) => {
      const mq = window.matchMedia(standaloneQuery);
      mq.addEventListener("change", l);
      return () => mq.removeEventListener("change", l);
    },
    readStandalone,
    () => false,
  );
}

export function PwaSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not fatal: the site works the same without it; Android just won't offer the prompt.
    });
  }, []);
  return null;
}
