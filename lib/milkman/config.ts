// Feature flag + server config for the Milkman voice assistant. The button
// only shows when NEXT_PUBLIC_MILKMAN=1 (and the viewer is signed in), and the
// token route refuses to mint unless LiveKit is configured too, so prod is
// unaffected until both are set.


/** Non-production LiveKit Cloud deployment to dispatch, e.g. "staging".
 *  Distinct from the container-side LIVEKIT_AGENT_DEPLOYMENT that LiveKit Cloud
 *  injects into the agent worker. Empty or unset means production: the
 *  `deployment` field is omitted from the dispatch. */
export function agentDeploymentTarget(env: Record<string, string | undefined> = process.env): string | undefined {
  const v = env.LIVEKIT_AGENT_DEPLOYMENT_TARGET?.trim();
  return v || undefined;
}

export const milkmanFlagOn = () => process.env.NEXT_PUBLIC_MILKMAN === "1";

export type MilkmanServerConfig = {
  url: string;
  apiKey: string;
  apiSecret: string;
  agentName: string;
  /** Secret for the agent's tool pass. Defaults to the LiveKit API secret. */
  toolsSecret: string;
  /** Set when LIVEKIT_AGENT_DEPLOYMENT_TARGET is non-empty. */
  deployment?: string;
};

export function milkmanServerConfig(env: Record<string, string | undefined> = process.env): MilkmanServerConfig | null {
  if (env.NEXT_PUBLIC_MILKMAN !== "1") return null;
  const url = env.LIVEKIT_URL;
  const apiKey = env.LIVEKIT_API_KEY;
  const apiSecret = env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return null;
  return {
    url,
    apiKey,
    apiSecret,
    agentName: env.MILKMAN_AGENT_NAME || "milkman",
    toolsSecret: env.MILKMAN_TOOLS_SECRET || apiSecret,
    deployment: agentDeploymentTarget(env),
  };
}

/** Token only needs to last until the room join. */
export const MILKMAN_TOKEN_TTL = "2m";
/** The tool pass must outlive the longest session (hard cap below) with slack. */
export const MILKMAN_TOOL_PASS_SECONDS = 10 * 60;
/** Client-side hard stop; the agent enforces its own (see agent-milkman). */
export const MILKMAN_IDLE_MS = 60_000;
export const MILKMAN_MAX_MS = 4 * 60_000;

/** Metadata the token route puts on the dispatch; the agent parses the same shape. */
export type MilkmanMetadata = {
  userId: string;
  playerId: string | null;
  /** Linked player's name, so the agent can greet and say "your". */
  playerName: string | null;
  toolPass: string;
  toolsUrl: string;
  /** Allowlisted models for this session (env defaults if unset in admin). */
  models: {
    stt: string;
    sttLanguage: string;
    llm: string;
    tts: string;
    ttsVoice: string;
  };
};
