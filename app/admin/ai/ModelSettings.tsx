"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { OPTIONS, type MilkmanModels, type ModelSlot } from "@/lib/milkman/models";
import type { CheckResult } from "@/lib/milkman/inference-check";
import { resetMilkmanModels, saveMilkmanModels, testMilkmanModels, type ModelTest } from "./actions";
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
  const [testing, setTesting] = useState<"llm" | "tts" | null>(null);
  const [results, setResults] = useState<ModelTest>({});

  const runTest = async (which: "llm" | "tts") => {
    setTesting(which);
    const res = await testMilkmanModels(which === "llm" ? { llm: values.llm } : { tts: values.tts, ttsVoice: values.ttsVoice });
    setTesting(null);
    if ("error" in res) toast.error(res.error);
    else setResults((r) => ({ ...r, ...res }));
  };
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
            <input
              type="text"
              list={`milkman-${slot}`}
              value={values[slot]}
              placeholder={`Default: ${defaults[slot]}`}
              onChange={(e) => {
                setValues((v) => ({ ...v, [slot]: e.target.value }));
                if (slot === "llm") setResults((r) => ({ ...r, llm: undefined }));
                if (slot === "tts" || slot === "ttsVoice") setResults((r) => ({ ...r, tts: undefined }));
              }}
              disabled={pending}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              className="w-full min-h-11 rounded border border-rule bg-board-3 px-3 font-mono text-[14px] text-ink focus:outline-none focus:border-ice"
            />
            <datalist id={`milkman-${slot}`}>
              {OPTIONS[slot].map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                  {o.note ? ` (${o.note})` : ""}
                </option>
              ))}
            </datalist>
            <span className="block text-[12px] text-ink-faint">
              Effective now: <span className="font-mono text-ink-dim">{effective[slot]}</span>
              {isDefault ? " · default" : ""}
            </span>
            {(slot === "llm" || slot === "ttsVoice") && (
              <TestRow
                label={slot === "llm" ? "Test language model" : "Test voice"}
                busy={testing === (slot === "llm" ? "llm" : "tts")}
                disabled={pending || testing !== null}
                onTest={() => void runTest(slot === "llm" ? "llm" : "tts")}
                result={slot === "llm" ? results.llm : results.tts}
              />
            )}
          </label>
        );
      })}
      <p className="text-[13px] text-ink-dim leading-relaxed">
        Changes apply to the next Milkman session; you don&apos;t need to redeploy the agent. The{" "}
        <a href="/admin/costs" className="text-ice hover:text-ink">
          cost tracker
        </a>{" "}
        needs a price row for any model that isn&apos;t already priced, or that usage shows as unpriced.
        Type any LiveKit Inference model or voice; the lists are suggestions. Saving checks the shape
        (provider/model, or a voice id or name alone), and the Test buttons make one small real request.
        If a saved model still fails mid-session, the Milkman falls back to the default. Speech to text
        can&apos;t be tested here, so try a session after changing it.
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

function TestRow({
  label,
  busy,
  disabled,
  onTest,
  result,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  onTest: () => void;
  result?: CheckResult;
}) {
  return (
    <span className="flex flex-wrap items-center gap-3 pt-1">
      <button
        type="button"
        onClick={onTest}
        disabled={disabled}
        className="min-h-10 px-4 border border-rule text-ink-dim hover:text-ink hover:border-ice font-semibold tracking-[0.06em] text-[13px] rounded transition-colors disabled:opacity-50"
      >
        {busy ? "TESTING…" : label.toUpperCase()}
      </button>
      {result && !result.ok && (
        <span role="alert" className="text-[13px] text-goal break-words">
          {result.error}
        </span>
      )}
      {result?.ok && !result.audio && <span className="text-[13px] text-win">Works.</span>}
      {result?.ok && result.audio && (
        <span className="flex items-center gap-2 text-[13px] text-win">
          Works.
          {/* Plays the line it just spoke, so you can hear the voice before saving. */}
          <audio src={result.audio} controls autoPlay className="h-9" />
        </span>
      )}
    </span>
  );
}
