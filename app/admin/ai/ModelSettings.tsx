"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { OPTIONS, type MilkmanModels, type ModelSlot } from "@/lib/milkman/models";
import { resetMilkmanModels, saveMilkmanModels } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";

const SLOTS: { slot: ModelSlot; label: string }[] = [
  { slot: "stt", label: "Speech to text" },
  { slot: "sttLanguage", label: "STT language" },
  { slot: "llm", label: "Language model" },
  { slot: "tts", label: "Text to speech" },
  { slot: "ttsVoice", label: "TTS voice" },
];

export function ModelSettings({
  saved,
  effective,
  defaults,
}: {
  saved: Partial<MilkmanModels> | null;
  effective: MilkmanModels;
  defaults: MilkmanModels;
}) {
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<ModelSlot, string>>({
    stt: saved?.stt ?? "",
    sttLanguage: saved?.sttLanguage ?? "",
    llm: saved?.llm ?? "",
    tts: saved?.tts ?? "",
    ttsVoice: saved?.ttsVoice ?? "",
  });

  const save = () =>
    start(async () => {
      const res = await saveMilkmanModels(values);
      if (!res.ok) toast.error(res.error);
      else toast.success(res.message ?? "Saved");
    });

  const reset = () =>
    start(async () => {
      const res = await resetMilkmanModels();
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(res.message ?? "Reset");
        setValues({ stt: "", sttLanguage: "", llm: "", tts: "", ttsVoice: "" });
      }
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="panel p-5 space-y-5"
    >
      {SLOTS.map(({ slot, label }) => {
        const isDefault = !values[slot] || values[slot] === defaults[slot];
        return (
          <label key={slot} className="block space-y-1.5">
            <span className="eyebrow">{label}</span>
            <select
              value={values[slot]}
              onChange={(e) => setValues((v) => ({ ...v, [slot]: e.target.value }))}
              disabled={pending}
              className="w-full min-h-11 rounded border border-rule bg-board-3 px-3 text-[14px] text-ink focus:outline-none focus:border-ice"
            >
              <option value="">Default ({defaults[slot]})</option>
              {OPTIONS[slot].map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label} — {o.id}
                  {o.note ? ` (${o.note})` : ""}
                  {o.verified ? "" : " [unverified]"}
                </option>
              ))}
            </select>
            <span className="block text-[12px] text-ink-faint">
              Effective now: <span className="font-mono text-ink-dim">{effective[slot]}</span>
              {isDefault ? " · default" : ""}
            </span>
          </label>
        );
      })}
      <p className="text-[13px] text-ink-dim leading-relaxed">
        Changes apply to the next Milkman session; you don&apos;t need to redeploy the agent. The{" "}
        <a href="/admin/costs" className="text-ice hover:text-ink">
          cost tracker
        </a>{" "}
        needs a price row for any model that isn&apos;t already priced, or that usage shows as unpriced.
        Model strings are allowlisted; anything else is rejected.
      </p>
      <div className="flex flex-wrap gap-3">
        <SubmitButton
          disabled={pending}
          className="min-h-11 px-5 bg-goal hover:bg-goal-glow text-board font-semibold tracking-[0.06em] text-[15px] rounded transition-colors disabled:opacity-50"
        >
          SAVE
        </SubmitButton>
        <button
          type="button"
          onClick={reset}
          disabled={pending}
          className="min-h-11 px-5 border border-rule text-ink-dim hover:text-ink hover:border-ice font-semibold tracking-[0.06em] text-[15px] rounded transition-colors disabled:opacity-50"
        >
          RESET TO DEFAULTS
        </button>
      </div>
    </form>
  );
}
