import type { UsageEvent } from "./report";

/** Shape of the Vercel AI SDK's `usage` (v5+; v4 used promptTokens/completionTokens). */
export type AiSdkUsage = {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

/** Converts AI SDK `usage` into events. `inputTokens` includes cached tokens. */
export function eventsFromAiSdkUsage(model: string, usage: AiSdkUsage, provider?: string): UsageEvent[] {
  const input = usage.inputTokens ?? usage.promptTokens ?? 0;
  const output = usage.outputTokens ?? usage.completionTokens ?? 0;
  const cached = Math.min(usage.cachedInputTokens ?? 0, input);
  const events: UsageEvent[] = [];
  const add = (metric: UsageEvent["metric"], quantity: number) => {
    if (quantity > 0) events.push({ model, provider, metric, quantity });
  };
  add("llm_input_tokens", input - cached);
  add("llm_cached_tokens", cached);
  add("llm_output_tokens", output);
  return events;
}
