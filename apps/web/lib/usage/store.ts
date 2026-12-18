import "server-only";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { estimateCostUsd, roundUsd, type PriceRow } from "./cost";
import type { IngestPayload } from "./validate";

export type StoreResult = { ok: true; inserted: number; unpriced: number } | { ok: false; status: number; error: string };

/**
 * Prices events from the price table and upserts them (service role; bypasses
 * RLS). Re-sending the same (source, session, model, metric) replaces the row.
 */
export async function storeUsage(payload: IngestPayload, now: Date = new Date()): Promise<StoreResult> {
  const db = createSupabaseServiceClient();
  const { data: priceRows, error: priceErr } = await db.from("ai_price_table").select("model, unit, usd_per_unit, effective_from");
  if (priceErr) return { ok: false, status: 500, error: "price_lookup_failed" };
  const prices: PriceRow[] = (priceRows ?? []).map((p) => ({ ...p, usd_per_unit: Number(p.usd_per_unit) }));

  let unpriced = 0;
  const rows = payload.events.map((e) => {
    // An explicit cost (e.g. OpenRouter's exact charge) beats the price table.
    const cost = e.est_cost_usd ?? estimateCostUsd(prices, e.model, e.metric, e.quantity, now);
    if (cost == null) unpriced++;
    return {
      source: payload.source,
      session_id: payload.session_id,
      user_id: payload.user_id,
      game_id: payload.game_id,
      provider: e.provider ?? null,
      model: e.model,
      metric: e.metric,
      quantity: e.quantity,
      est_cost_usd: cost == null ? null : roundUsd(cost),
    };
  });

  const { error } = await db.from("ai_usage_events").upsert(rows, { onConflict: "source,session_id,model,metric" });
  if (error) {
    // 23503 = unknown user_id / game_id.
    if (error.code === "23503") return { ok: false, status: 422, error: "unknown_user_or_game" };
    return { ok: false, status: 500, error: "insert_failed" };
  }
  return { ok: true, inserted: rows.length, unpriced };
}
