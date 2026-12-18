"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setAvailability } from "@/app/account/actions";

// 52px primary-size toggles; the chosen answer fills with Rink Ice.
const btn = "min-h-13 font-bold tracking-[0.06em] text-[15px] rounded-md border transition-colors disabled:opacity-50";
const on = "bg-ice text-board border-ice";
const off = "bg-board-3 text-ink-dim border-rule-strong hover:border-ice hover:text-ink";

export function CheckInToggle({
  gameId,
  status,
}: {
  gameId: string;
  status: "in" | "out" | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const set = (choice: "in" | "out") => {
    setError(null);
    const target = status === choice ? null : choice; // re-tap active = clear
    startTransition(async () => {
      const res = await setAvailability({ gameId, status: target });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
      } else {
        toast.success(res.message ?? "Saved");
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => set("in")}
          disabled={pending}
          aria-pressed={status === "in"}
className={`${btn} ${status === "in" ? on : off}`}
        >
          IN
        </button>
        <button
          type="button"
          onClick={() => set("out")}
          disabled={pending}
          aria-pressed={status === "out"}
className={`${btn} ${status === "out" ? on : off}`}
        >
          OUT
        </button>
      </div>
      {error && (
        <p role="alert" className="text-loss text-[12px]">
          {error}
        </p>
      )}
      <p className="eyebrow text-[12px] text-ink-faint">
        {status === "in"
          ? "You're in. Tap IN again to clear."
          : status === "out"
            ? "You're out. Tap OUT again to clear."
            : "No response yet."}
      </p>
    </div>
  );
}
