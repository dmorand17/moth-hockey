// Feature flag + server config for the voice scorekeeper. The UI only shows
// when NEXT_PUBLIC_VOICE_SCOREKEEPER=1, and the token route refuses to mint
// unless LiveKit is configured too, so prod is unaffected until both are set.


/** Non-production LiveKit Cloud deployment to dispatch, e.g. "staging".
 *  Distinct from the container-side LIVEKIT_AGENT_DEPLOYMENT that LiveKit Cloud
 *  injects into the agent worker. Empty or unset means production: the
 *  `deployment` field is omitted from the dispatch. */
export function agentDeploymentTarget(env: Record<string, string | undefined> = process.env): string | undefined {
  const v = env.LIVEKIT_AGENT_DEPLOYMENT_TARGET?.trim();
  return v || undefined;
}

export const voiceFlagOn = () => process.env.NEXT_PUBLIC_VOICE_SCOREKEEPER === "1";

export type VoiceServerConfig = {
  url: string;
  apiKey: string;
  apiSecret: string;
  agentName: string;
  /** Set when LIVEKIT_AGENT_DEPLOYMENT_TARGET is non-empty. */
  deployment?: string;
};

export function voiceServerConfig(env: Record<string, string | undefined> = process.env): VoiceServerConfig | null {
  if (env.NEXT_PUBLIC_VOICE_SCOREKEEPER !== "1") return null;
  const url = env.LIVEKIT_URL;
  const apiKey = env.LIVEKIT_API_KEY;
  const apiSecret = env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret, agentName: env.LIVEKIT_AGENT_NAME || "moth-scorekeeper", deployment: agentDeploymentTarget(env) };
}

// Tokens are short-lived: they only need to last until the room join.
export const VOICE_TOKEN_TTL = "15m";
