// Runtime configuration, from env. Defaults use LiveKit Inference model strings
// (cheap STT, small LLM, cheap TTS), so no provider keys are needed.
// LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are read by the SDK itself
// (LiveKit Cloud injects them).

const env = (k: string, d: string) => {
  const v = process.env[k];
  return v && v.trim() ? v.trim() : d;
};
const num = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n > 0 ? n : d;
};

/** What the assistant calls itself. The league's Milkman is Doug; this is his sidekick. */
export const DEFAULT_PERSONA_NAME = 'Junior Milkman';

export const config = {
  /** Candidates: Junior Milkman, Half & Half, Milk Duds, Skim, Cream of the Crop. */
  personaName: env('MILKMAN_PERSONA_NAME', DEFAULT_PERSONA_NAME).replace(/[^\p{L}\p{N} &'.-]/gu, '').slice(0, 40).trim() || DEFAULT_PERSONA_NAME,
  /** Must match MILKMAN_AGENT_NAME in the Next.js app (default `milkman`). */
  agentName: env('MILKMAN_AGENT_NAME', 'milkman'),
  sttModel: env('MILKMAN_STT_MODEL', 'deepgram/nova-3'),
  sttLanguage: env('MILKMAN_STT_LANGUAGE', 'en'),
  llmModel: env('MILKMAN_LLM_MODEL', 'openai/gpt-4.1-mini'),
  ttsModel: env('MILKMAN_TTS_MODEL', 'cartesia/sonic-3'),
  ttsVoice: env('MILKMAN_TTS_VOICE', '9626c31c-bec5-4cca-baa8-f8ba9e84c8bc'),
  /** Leave after this long with no one talking. */
  idleMs: num('MILKMAN_IDLE_SECONDS', 60) * 1000,
  /** Hard cap on one session, whatever is happening. */
  maxMs: num('MILKMAN_MAX_SECONDS', 240) * 1000,
  /** Per-request timeout for the app's read-only data routes. */
  toolTimeoutMs: num('MILKMAN_TOOL_TIMEOUT_MS', 8000),
};
