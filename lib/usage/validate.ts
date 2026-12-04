import { METRICS, SOURCES, type UsageMetric, type UsageSource } from "./cost";

export type IngestEvent = {
  model: string;
  provider?: string;
  metric: UsageMetric;
  quantity: number;
  /** Exact cost from the provider; overrides the price-table estimate. */
  est_cost_usd?: number;
};

export type IngestPayload = {
  source: UsageSource;
  session_id: string;
  user_id: string | null;
  game_id: string | null;
  events: IngestEvent[];
};

export const MAX_EVENTS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.length >= 1 && v.length <= max ? v : null;

export type ValidateResult = { ok: true; value: IngestPayload } | { ok: false; error: string };

export function validateIngestPayload(body: unknown): ValidateResult {
  if (!isObj(body)) return { ok: false, error: "body must be an object" };

  const source = body.source;
  if (typeof source !== "string" || !(SOURCES as readonly string[]).includes(source)) {
    return { ok: false, error: `source must be one of ${SOURCES.join(", ")}` };
  }
  const session_id = str(body.session_id, 200);
  if (!session_id) return { ok: false, error: "session_id is required (1-200 chars)" };

  const ids: Record<"user_id" | "game_id", string | null> = { user_id: null, game_id: null };
  for (const key of ["user_id", "game_id"] as const) {
    const v = body[key];
    if (v == null) continue;
    if (typeof v !== "string" || !UUID.test(v)) return { ok: false, error: `${key} must be a uuid or null` };
    ids[key] = v.toLowerCase();
  }

  if (!Array.isArray(body.events) || body.events.length === 0) {
    return { ok: false, error: "events must be a non-empty array" };
  }
  if (body.events.length > MAX_EVENTS) return { ok: false, error: `at most ${MAX_EVENTS} events per request` };

  const events: IngestEvent[] = [];
  for (const [i, raw] of body.events.entries()) {
    if (!isObj(raw)) return { ok: false, error: `events[${i}] must be an object` };
    const model = str(raw.model, 200);
    if (!model) return { ok: false, error: `events[${i}].model is required` };
    if (typeof raw.metric !== "string" || !(METRICS as readonly string[]).includes(raw.metric)) {
      return { ok: false, error: `events[${i}].metric must be one of ${METRICS.join(", ")}` };
    }
    const q = raw.quantity;
    if (typeof q !== "number" || !Number.isFinite(q) || q < 0 || q > 1e12) {
      return { ok: false, error: `events[${i}].quantity must be a finite number >= 0` };
    }
    const ev: IngestEvent = { model, metric: raw.metric as UsageMetric, quantity: q };
    if (raw.provider != null) {
      const p = str(raw.provider, 100);
      if (!p) return { ok: false, error: `events[${i}].provider must be a short string` };
      ev.provider = p;
    }
    if (raw.est_cost_usd != null) {
      const c = raw.est_cost_usd;
      if (typeof c !== "number" || !Number.isFinite(c) || c < 0 || c > 1e6) {
        return { ok: false, error: `events[${i}].est_cost_usd must be a number >= 0` };
      }
      ev.est_cost_usd = c;
    }
    events.push(ev);
  }

  return { ok: true, value: { source: source as UsageSource, session_id, ...ids, events } };
}
