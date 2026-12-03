// Runtime configuration, from env. Defaults use LiveKit Inference model strings
// so no provider keys are needed. LIVEKIT_URL / LIVEKIT_API_KEY /
// LIVEKIT_API_SECRET are read by the SDK itself (LiveKit Cloud injects them).

const env = (k: string, d: string) => {
  const v = process.env[k];
  return v && v.trim() ? v.trim() : d;
};

export const config = {
  /** Must match LIVEKIT_AGENT_NAME in the Next.js app: the token dispatches this name. */
  agentName: env('LIVEKIT_AGENT_NAME', 'moth-scorekeeper'),
  sttModel: env('VOICE_STT_MODEL', 'deepgram/nova-3'),
  sttLanguage: env('VOICE_STT_LANGUAGE', 'en'),
  llmModel: env('VOICE_LLM_MODEL', 'openai/gpt-4.1-mini'),
  ttsModel: env('VOICE_TTS_MODEL', 'cartesia/sonic-3'),
  ttsVoice: env('VOICE_TTS_VOICE', '9626c31c-bec5-4cca-baa8-f8ba9e84c8bc'),
  noiseCancellation: env('VOICE_NOISE_CANCELLATION', '1') === '1',
  /** Only these participant identities may drive the agent (set by the app's token route). */
  identityPrefix: 'scorekeeper-',
};
