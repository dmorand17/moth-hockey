"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { detectIosBrowser, detectPlatform, type InstallPlatform, type IosBrowser } from "@/lib/install";
import { promptInstall, useCanPromptInstall, useIsStandalone, useJustInstalled } from "@/components/PwaSetup";

const noSubscribe = () => () => {};

function useDevice(): { platform: InstallPlatform; iosBrowser: IosBrowser } | null {
  const ua = useSyncExternalStore(noSubscribe, () => navigator.userAgent, () => null);
  const touch = useSyncExternalStore(noSubscribe, () => navigator.maxTouchPoints ?? 0, () => 0);
  if (ua === null) return null;
  return { platform: detectPlatform(ua, touch), iosBrowser: detectIosBrowser(ua) };
}

function useHost(): string | null {
  return useSyncExternalStore(noSubscribe, () => window.location.host, () => null);
}

const Key = ({ children }: { children: ReactNode }) => (
  <span className="font-semibold text-ink">{children}</span>
);

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-[16px] leading-6 text-ink-dim">
          <span
            aria-hidden
            className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-rule-strong text-[13px] font-bold text-ink"
          >
            {i + 1}
          </span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function PlatformCard({
  title,
  mine,
  children,
}: {
  title: string;
  mine: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`panel p-5 md:p-6 space-y-4 ${mine ? "border-ice/60" : ""}`} aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[20px] font-bold leading-7 text-ink">{title}</h2>
        {mine && <span className="eyebrow text-ice">Your phone</span>}
      </div>
      {children}
    </section>
  );
}

function IosCard({ mine, browser }: { mine: boolean; browser: IosBrowser | null }) {
  return (
    <PlatformCard title="iPhone and iPad" mine={mine}>
      {mine && browser === "other" && (
        <p className="text-[15px] leading-6 text-ink-dim">
          You&apos;re in an app&apos;s built-in browser, which can&apos;t add to the home screen. Open this page in{" "}
          <Key>Safari</Key> first (look for <Key>Open in Safari</Key> in the ••• menu), then follow the steps.
        </p>
      )}
      <h3 className="eyebrow">In Safari</h3>
      <Steps
        items={[
          <>
            Tap the <Key>Share</Key> button, the square with an arrow pointing up. If you don&apos;t see it, tap{" "}
            <Key>•••</Key> next to the address bar first.
          </>,
          <>
            Scroll down and tap <Key>Add to Home Screen</Key>.
          </>,
          <>
            If there&apos;s an <Key>Open as Web App</Key> switch, leave it on. Tap <Key>Add</Key>.
          </>,
          <>
            Open M.O.T.H from your home screen and sign in there with the code from the sign-in email.
            The app doesn&apos;t share Safari&apos;s sign-in, and the email&apos;s link opens Safari.
          </>,
        ]}
      />
      <p className="text-[15px] leading-6 text-ink-faint">
        In Chrome on iPhone, tap the <Key>Share</Key> button in the address bar, then <Key>Add to Home Screen</Key>.
      </p>
    </PlatformCard>
  );
}

function AndroidCard({ mine, canPrompt }: { mine: boolean; canPrompt: boolean }) {
  const [pending, setPending] = useState(false);
  return (
    <PlatformCard title="Android" mine={mine}>
      {canPrompt && (
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              await promptInstall();
            } finally {
              setPending(false);
            }
          }}
          className="w-full min-h-[52px] rounded-md bg-ice px-5 text-[16px] font-bold text-board disabled:opacity-60"
        >
          Install the M.O.T.H app
        </button>
      )}
      <h3 className="eyebrow">{canPrompt ? "Or from the Chrome menu" : "In Chrome"}</h3>
      <Steps
        items={[
          <>
            Tap the <Key>⋮</Key> menu at the top right.
          </>,
          <>
            Tap <Key>Add to Home screen</Key> (on some phones it says <Key>Install app</Key>).
          </>,
          <>
            Tap <Key>Install</Key>.
          </>,
        ]}
      />
      <p className="text-[15px] leading-6 text-ink-faint">
        In Samsung Internet, tap the <Key>☰</Key> menu, then <Key>Add page to</Key>, then <Key>Home screen</Key>.
      </p>
    </PlatformCard>
  );
}

export function InstallGuide() {
  const device = useDevice();
  const host = useHost();
  const standalone = useIsStandalone();
  const justInstalled = useJustInstalled();
  const canPrompt = useCanPromptInstall();

  if (standalone) {
    return (
      <div className="panel p-5 md:p-6">
        <h2 className="text-[20px] font-bold leading-7 text-ink">You&apos;re already in the app</h2>
        <p className="mt-2 text-[16px] leading-6 text-ink-dim">
          M.O.T.H is on your home screen. Send this page to a teammate who still types the address in.
        </p>
      </div>
    );
  }

  const platform = device?.platform ?? "other";
  const ios = <IosCard key="ios" mine={platform === "ios"} browser={device?.iosBrowser ?? null} />;
  const android = <AndroidCard key="android" mine={platform === "android"} canPrompt={canPrompt} />;

  return (
    <div className="space-y-4">
      {justInstalled && (
        <div role="status" className="panel-bare p-4 text-[16px] leading-6 text-ink">
          Installed. Find M.O.T.H on your home screen.
        </div>
      )}
      {platform === "other" && device && (
        <p className="text-[16px] leading-6 text-ink-dim">
          Open this page on your phone and follow the steps for it
          {host ? (
            <>
              : <span className="font-semibold text-ink">{host}/install</span>
            </>
          ) : null}
          .
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">{platform === "android" ? [android, ios] : [ios, android]}</div>
    </div>
  );
}
