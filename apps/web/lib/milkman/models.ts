// LiveKit Inference models and voices for the Milkman. Admins type any id on
// /admin/settings; isValidId checks its shape here, in the token route, and in the
// agent (models.py), and the page's Test button asks LiveKit whether it works.
// The lists below are suggestions only.
//
// Verified against LiveKit Inference docs
// (https://docs.livekit.io/agents/models/inference/) on 2026-12-04. Options
// marked `verified: false` were not found in that list and must not be invented;
// none are included below.

export type ModelSlot = "stt" | "sttLanguage" | "llm" | "tts" | "ttsVoice";

export type ModelOption = {
  id: string;
  label: string;
  verified: boolean;
  /** Shown in the dropdown, e.g. "deprecated, still the env default". */
  note?: string;
};

/** Env / code defaults. Match apps/agents/milkman/src/milkman/config.py. */
export const DEFAULT_MODELS = {
  stt: "deepgram/nova-3",
  sttLanguage: "en",
  llm: "google/gemma-4-31b-it",
  tts: "fishaudio/s2.1-pro",
  ttsVoice: "536d3a5e000945adb7038665781a4aca",
} as const;
export type MilkmanModels = { [K in keyof typeof DEFAULT_MODELS]: string };

export const STT_MODELS: ModelOption[] = [
  { id: "deepgram/nova-3", label: "Deepgram Nova-3", verified: true, note: "env default" },
  { id: "meta/muse-voice-transcribe-1.0", label: "Muse Voice Transcribe 1.0", verified: true },
  { id: "assemblyai/universal-3-6-pro", label: "AssemblyAI Universal-3.6 Pro", verified: true },
  { id: "cartesia/ink-whisper", label: "Cartesia Ink Whisper", verified: true },
  { id: "deepgram/flux-general-en", label: "Deepgram Flux (English)", verified: true },
  { id: "cartesia/ink-2", label: "Cartesia Ink 2 (English)", verified: true },
];

/** Language is a separate STT slot (MILKMAN_STT_LANGUAGE). Use this, not a ":en" suffix on the model id. */
export const STT_LANGUAGES: ModelOption[] = [
  { id: "en", label: "English (en)", verified: true, note: "env default" },
];

export const LLM_MODELS: ModelOption[] = [
  { id: "openai/gpt-4.1-mini", label: "GPT-4.1 mini", verified: true, note: "deprecated in LiveKit Inference" },
  { id: "openai/gpt-4.1", label: "GPT-4.1", verified: true, note: "deprecated in LiveKit Inference" },
  { id: "openai/gpt-4o-mini", label: "GPT-4o mini", verified: true, note: "deprecated in LiveKit Inference" },
  { id: "openai/gpt-5.4-mini", label: "GPT-5.4 mini", verified: true },
  { id: "google/gemma-4-31b-it", label: "Gemma 4 31B", verified: true, note: "env default" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", verified: true },
];

export const TTS_MODELS: ModelOption[] = [
  { id: "fishaudio/s2.1-pro", label: "Fish Audio S2.1 Pro", verified: true, note: "env default" },
  { id: "fishaudio/s3-pro", label: "Fish Audio S3 Pro", verified: true },
  { id: "fishaudio/s2-pro", label: "Fish Audio S2 Pro", verified: true },
  { id: "fishaudio/drama-3", label: "Fish Audio Drama 3", verified: true },
  { id: "cartesia/sonic-3", label: "Cartesia Sonic 3", verified: true },
  { id: "cartesia/sonic-3.6", label: "Cartesia Sonic 3.6", verified: true },
  { id: "inworld/inworld-tts-2", label: "Inworld TTS 2", verified: true },
  { id: "xai/tts-1", label: "xAI TTS 1", verified: true, note: "no expressive mode" },
  { id: "gradium/default", label: "Gradium", verified: true, note: "no expressive mode" },
  { id: "rime/coda", label: "Rime Coda", verified: true, note: "no expressive mode" },
];

/** Voice ids (the part after the model in a "model:voice" descriptor). */
export const TTS_VOICES: ModelOption[] = [
  { id: "536d3a5e000945adb7038665781a4aca", label: "Ethan (curious explainer)", verified: true, note: "env default; Fish Audio" },
  { id: "bf322df2096a46f18c579d0baa36f41d", label: "Adrian (friendly, casual American male)", verified: true, note: "Fish Audio" },
  { id: "9a9cf47702da476aa4629e2506d4a857", label: "Hannah (conversational specialist)", verified: true, note: "Fish Audio" },
  { id: "79d0bd3e4e5444b18f7b6d89b5927bf1", label: "Jordan (motivational speaker)", verified: true, note: "Fish Audio" },
  { id: "e3cd384158934cc9a01029cd7d278634", label: "Laura (confident female narrator)", verified: true, note: "Fish Audio" },
  { id: "933563129e564b19a115bedd57b7406a", label: "Sarah (engaged speaker)", verified: true, note: "Fish Audio" },
  { id: "b347db033a6549378b48d00acb0d06cd", label: "Selene (meditative female voice)", verified: true, note: "Fish Audio" },
  // Sports-page picks from docs/MILKMAN-VOICES.md. The note names the TTS model each voice needs.
  { id: "Edward", label: "Edward (fast-talking, emphatic American male)", verified: true, note: "Inworld: inworld/inworld-tts-2" },
  { id: "Ashley", label: "Ashley (warm, natural American female)", verified: true, note: "Inworld: inworld/inworld-tts-2" },
  { id: "a167e0f3-df7e-4d52-a9c3-f949145efdab", label: "Blake (energetic American male)", verified: true, note: "Cartesia: cartesia/sonic-3" },
  { id: "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc", label: "Jacqueline (confident, young American female)", verified: true, note: "Cartesia: cartesia/sonic-3" },
  { id: "helios", label: "Helios (upbeat, energetic)", verified: true, note: "xAI: xai/tts-1, no expressive mode" },
  { id: "atlas", label: "Atlas (confident, announcer-like)", verified: true, note: "xAI: xai/tts-1, no expressive mode" },
  { id: "6MFfc37kq0sBjBjy", label: "Sterling (warm, theatrical American male)", verified: true, note: "Gradium: gradium/default, no expressive mode" },
  { id: "astra", label: "Astra (chipper, upbeat American female)", verified: true, note: "Rime: rime/coda, no expressive mode" },
];

export const OPTIONS: Record<ModelSlot, ModelOption[]> = {
  stt: STT_MODELS,
  sttLanguage: STT_LANGUAGES,
  llm: LLM_MODELS,
  tts: TTS_MODELS,
  ttsVoice: TTS_VOICES,
};

// Shapes only, kept in step with ID_PATTERNS in apps/agents/milkman/src/milkman/models.py.
const MODEL_ID = /^[a-z0-9-]+\/[A-Za-z0-9._-]{1,80}$/;
const ID_PATTERNS: Record<ModelSlot, RegExp> = {
  stt: MODEL_ID,
  sttLanguage: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/,
  llm: MODEL_ID,
  tts: MODEL_ID,
  ttsVoice: /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/,
};

/** Well formed for its slot. Whether LiveKit serves it is the Test button's job. */
export const isValidId = (slot: ModelSlot, id: string): boolean => ID_PATTERNS[slot].test(id);

/** Env overrides, then the code defaults. Invalid env values are ignored. */
export function envDefaults(env: Record<string, string | undefined> = process.env): MilkmanModels {
  const pick = (slot: ModelSlot, envKey: string, fallback: string) => {
    const v = env[envKey]?.trim();
    return v && isValidId(slot, v) ? v : fallback;
  };
  return {
    stt: pick("stt", "MILKMAN_STT_MODEL", DEFAULT_MODELS.stt),
    sttLanguage: pick("sttLanguage", "MILKMAN_STT_LANGUAGE", DEFAULT_MODELS.sttLanguage),
    llm: pick("llm", "MILKMAN_LLM_MODEL", DEFAULT_MODELS.llm),
    tts: pick("tts", "MILKMAN_TTS_MODEL", DEFAULT_MODELS.tts),
    ttsVoice: pick("ttsVoice", "MILKMAN_TTS_VOICE", DEFAULT_MODELS.ttsVoice),
  };
}

/** A saved (possibly partial) row over the env defaults. Unknown ids are dropped. */
export function resolveModels(saved: Partial<MilkmanModels> | null, base: MilkmanModels = envDefaults()): MilkmanModels {
  const out = { ...base };
  if (!saved) return out;
  (Object.keys(out) as ModelSlot[]).forEach((slot) => {
    const v = saved[slot]?.trim();
    if (v && isValidId(slot, v)) out[slot] = v;
  });
  return out;
}
