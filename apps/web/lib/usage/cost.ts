// Pure cost math for AI / LiveKit usage. No I/O, safe to import anywhere.

export const SOURCES = ["scorekeeper_agent", "milkman", "write_ups", "other"] as const;
export type UsageSource = (typeof SOURCES)[number];

export const METRICS = [
  "agent_session_minutes",
  "stt_audio_seconds",
  "llm_input_tokens",
  "llm_output_tokens",
  "llm_cached_tokens",
  "tts_characters",
  "tts_audio_seconds",
] as const;
export type UsageMetric = (typeof METRICS)[number];

export type PriceRow = {
  model: string;
  unit: string;
  usd_per_unit: number;
  /** `YYYY-MM-DD` */
  effective_from: string;
};

const lastSegment = (model: string) => model.split("/").pop() ?? model;

/**
 * The price in force for (model, unit) on `at`: the newest row whose
 * effective_from is on or before that day. Falls back to matching on the model
 * name without its provider prefix ("nova-3"), since plugins report either
 * "deepgram/nova-3" or just "nova-3".
 */
export function findPrice(prices: PriceRow[], model: string, unit: string, at: Date): PriceRow | null {
  const day = at.toISOString().slice(0, 10);
  const pick = (match: (p: PriceRow) => boolean) =>
    prices
      .filter((p) => p.unit === unit && match(p) && p.effective_from <= day)
      .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0] ?? null;
  return pick((p) => p.model === model) ?? pick((p) => lastSegment(p.model) === lastSegment(model));
}

/** Estimated USD for one usage row, or null when there is no price for it. */
export function estimateCostUsd(prices: PriceRow[], model: string, metric: string, quantity: number, at: Date): number | null {
  const price = findPrice(prices, model, metric, at);
  if (!price) return null;
  return quantity * Number(price.usd_per_unit);
}

/** Round to 8 decimals (the column scale) so float noise never reaches the DB. */
export const roundUsd = (n: number) => Math.round(n * 1e8) / 1e8;

export const formatUsd = (n: number) =>
  n !== 0 && Math.abs(n) < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
