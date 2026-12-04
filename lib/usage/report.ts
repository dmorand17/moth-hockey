// Agent-side usage reporter. DEPENDENCY-FREE on purpose: copy this single file
// into a LiveKit Agents JS project (e.g. agent/src/usage.ts) and call
// `reportSessionUsage` from a shutdown callback. See docs/COSTS.md.
//
// It maps `session.usage.modelUsage` (LiveKit Agents JS >= 1.9; see
// https://docs.livekit.io/testing/observability/data/#session-usage) to the
// ingest payload of POST /api/admin/usage/ingest.

export type UsageSourceName = "scorekeeper_agent" | "milkman" | "write_ups" | "other";

export type UsageMetricName =
  | "agent_session_minutes"
  | "stt_audio_seconds"
  | "llm_input_tokens"
  | "llm_output_tokens"
  | "llm_cached_tokens"
  | "tts_characters"
  | "tts_audio_seconds";

export type UsageEvent = {
  model: string;
  provider?: string;
  metric: UsageMetricName;
  quantity: number;
  est_cost_usd?: number;
};

/** Structural subset of @livekit/agents' ModelUsage union (discriminated on `type`). */
export type ModelUsageLike =
  | { type: "llm_usage"; provider: string; model: string; inputTokens: number; inputCachedTokens: number; outputTokens: number }
  | { type: "stt_usage"; provider: string; model: string; audioDurationMs: number }
  | { type: "tts_usage"; provider: string; model: string; charactersCount: number; audioDurationMs: number }
  | { type: string; provider?: string; model?: string };

/** Model id as used in the price table: "deepgram/nova-3". Inference reports provider "livekit" in some versions. */
export function modelLabel(provider: string | undefined, model: string | undefined): string {
  const m = model ?? "unknown";
  if (m.includes("/")) return m;
  return provider && provider !== "livekit" ? `${provider}/${m}` : m;
}

/**
 * Converts cumulative per-model usage into ingest events.
 * - LLM: `inputTokens` already includes cached tokens, so billable input is
 *   input - cached; cached tokens are priced separately.
 * - Zero quantities are dropped. Other usage types (interruption, EOT) are ignored.
 */
export function eventsFromModelUsage(modelUsage: readonly ModelUsageLike[]): UsageEvent[] {
  const out: UsageEvent[] = [];
  const push = (u: { provider?: string; model?: string }, metric: UsageMetricName, quantity: number) => {
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    out.push({ model: modelLabel(u.provider, u.model), provider: u.provider, metric, quantity });
  };
  for (const u of modelUsage) {
    if (u.type === "llm_usage") {
      const l = u as Extract<ModelUsageLike, { type: "llm_usage" }>;
      push(l, "llm_input_tokens", Math.max(0, l.inputTokens - l.inputCachedTokens));
      push(l, "llm_cached_tokens", l.inputCachedTokens);
      push(l, "llm_output_tokens", l.outputTokens);
    } else if (u.type === "stt_usage") {
      const s = u as Extract<ModelUsageLike, { type: "stt_usage" }>;
      push(s, "stt_audio_seconds", s.audioDurationMs / 1000);
    } else if (u.type === "tts_usage") {
      const t = u as Extract<ModelUsageLike, { type: "tts_usage" }>;
      push(t, "tts_characters", t.charactersCount);
      push(t, "tts_audio_seconds", t.audioDurationMs / 1000);
    }
  }
  return out;
}

export type ReportOptions = {
  /** e.g. https://moth-hockey.vercel.app/api/admin/usage/ingest */
  url: string;
  /** USAGE_INGEST_TOKEN */
  token: string;
  source: UsageSourceName;
  /** Stable per session (room name + job id works). Re-sending replaces rows. */
  sessionId: string;
  userId?: string | null;
  gameId?: string | null;
  /** Wall-clock session length; recorded as LiveKit agent session minutes. */
  sessionMs?: number;
  modelUsage: readonly ModelUsageLike[];
  /** Price-table key for agent minutes. Default "livekit/agent-session". */
  agentSessionModel?: string;
  fetchImpl?: typeof fetch;
};

/** Never throws: usage reporting must not break a session shutdown. */
export async function reportSessionUsage(opts: ReportOptions): Promise<{ ok: boolean; status?: number; error?: string }> {
  const events = eventsFromModelUsage(opts.modelUsage);
  if (opts.sessionMs && opts.sessionMs > 0) {
    events.push({
      model: opts.agentSessionModel ?? "livekit/agent-session",
      provider: "livekit",
      metric: "agent_session_minutes",
      quantity: opts.sessionMs / 60_000,
    });
  }
  if (events.length === 0) return { ok: true };
  try {
    const res = await (opts.fetchImpl ?? fetch)(opts.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.token}` },
      body: JSON.stringify({
        source: opts.source,
        session_id: opts.sessionId,
        user_id: opts.userId ?? null,
        game_id: opts.gameId ?? null,
        events,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
