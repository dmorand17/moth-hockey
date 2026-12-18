import "server-only";
import { logEvent } from "@/lib/log";
import { eventsFromAiSdkUsage, type AiSdkUsage } from "./ai-sdk";
import type { UsageEvent, UsageSourceName } from "./report";
import { storeUsage } from "./store";

// In-process usage recording for AI calls made by the site itself (no HTTP
// hop, no ingest token). Best-effort: a tracking failure never fails the call.

export async function recordUsage(input: {
  source: UsageSourceName;
  /** Unique per call (provider generation id, or crypto.randomUUID()). */
  sessionId: string;
  userId?: string | null;
  gameId?: string | null;
  events: UsageEvent[];
}): Promise<void> {
  try {
    if (input.events.length === 0) return;
    const r = await storeUsage({
      source: input.source,
      session_id: input.sessionId,
      user_id: input.userId ?? null,
      game_id: input.gameId ?? null,
      events: input.events,
    });
    if (!r.ok) logEvent("usage.record_failed", { source: input.source, error: r.error }, "warn");
  } catch (e) {
    logEvent("usage.record_failed", { source: input.source, error: e instanceof Error ? e.message : String(e) }, "warn");
  }
}

/**
 * Record a Vercel AI SDK call:
 *   const r = await generateText({ model, prompt });
 *   await recordAiSdkUsage({ source: "other", model: "openai/gpt-4.1-mini", usage: r.usage });
 * Add the model + per-token prices on /admin/costs, or pass `costUsd` when the
 * provider returns the exact cost (OpenRouter does).
 */
export async function recordAiSdkUsage(input: {
  source?: UsageSourceName;
  model: string;
  usage: AiSdkUsage;
  sessionId?: string;
  userId?: string | null;
  gameId?: string | null;
  costUsd?: number | null;
}): Promise<void> {
  const events = eventsFromAiSdkUsage(input.model, input.usage);
  // Exact provider cost: attach it to the first row; the rest are zero-cost
  // fallbacks, only used when the price table has no entry.
  if (input.costUsd != null && events.length > 0) {
    events.forEach((e, i) => (e.est_cost_usd = i === 0 ? input.costUsd! : 0));
  }
  await recordUsage({
    source: input.source ?? "other",
    sessionId: input.sessionId ?? crypto.randomUUID(),
    userId: input.userId,
    gameId: input.gameId,
    events,
  });
}
