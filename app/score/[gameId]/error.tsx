"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import Link from "next/link";

// Shown instead of the live scoring screen when it fails to load or render
// (for example a dropped connection at the rink). Saved events are in the
// database, so retrying is safe.
export default function ScoreError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="space-y-4 py-8">
      <h2 className="font-semibold text-[20px] text-ink">The scoring screen didn&apos;t load</h2>
      <p className="text-[15px] text-ink-dim">
        Goals and penalties you already saved are safe. Check your signal, then retry.
      </p>
      <button
        type="button"
        onClick={() => unstable_retry()}
        className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] bg-ice text-board border border-ice hover:opacity-90"
      >
        Retry
      </button>
      <Link
        href="/score"
        className="flex items-center justify-center min-h-[44px] text-[14px] text-ink-dim hover:text-ink"
      >
        Back to games
      </Link>
    </div>
  );
}
