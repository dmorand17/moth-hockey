import { describe, expect, test } from "bun:test";
import { checkIngestAuth } from "./auth";
import { validateIngestPayload } from "./validate";

const TOKEN = "a".repeat(32);
const GAME = "6f1c1b9e-1f6a-4d9e-8d2a-0a5b8f7c1234";

describe("checkIngestAuth", () => {
  test("accepts the exact bearer token", () => {
    expect(checkIngestAuth(`Bearer ${TOKEN}`, TOKEN)).toEqual({ ok: true });
  });
  test("rejects a missing, malformed or wrong token with 401", () => {
    for (const h of [null, "", TOKEN, `Basic ${TOKEN}`, `Bearer ${"b".repeat(32)}`, `Bearer ${TOKEN}x`, "Bearer "]) {
      expect(checkIngestAuth(h, TOKEN)).toEqual({ ok: false, status: 401, error: "unauthorized" });
    }
  });
  test("disables the endpoint (503) when the server token is unset or under 32 chars", () => {
    expect(checkIngestAuth(`Bearer ${TOKEN}`, undefined).ok).toBe(false);
    const short = "s".repeat(31);
    expect(checkIngestAuth(`Bearer ${short}`, short)).toEqual({ ok: false, status: 503, error: "ingest_not_configured" });
    expect(checkIngestAuth(`Bearer x`, "")).toMatchObject({ status: 503 });
  });
});

const good = () => ({
  source: "scorekeeper_agent",
  session_id: "room-1:job-1",
  game_id: GAME,
  events: [{ model: "deepgram/nova-3", metric: "stt_audio_seconds", quantity: 12.5 }],
});

describe("validateIngestPayload", () => {
  test("accepts a valid payload and normalizes optional ids", () => {
    const r = validateIngestPayload(good());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toMatchObject({ source: "scorekeeper_agent", user_id: null, game_id: GAME });
  });
  test.each([
    ["non-object body", "nope"],
    ["array body", []],
    ["unknown source", { ...good(), source: "evil" }],
    ["missing session_id", { ...good(), session_id: "" }],
    ["bad game uuid", { ...good(), game_id: "123" }],
    ["bad user uuid", { ...good(), user_id: 5 }],
    ["empty events", { ...good(), events: [] }],
    ["events not array", { ...good(), events: {} }],
    ["unknown metric", { ...good(), events: [{ model: "m", metric: "gpu_hours", quantity: 1 }] }],
    ["negative quantity", { ...good(), events: [{ model: "m", metric: "tts_characters", quantity: -1 }] }],
    ["NaN-ish quantity", { ...good(), events: [{ model: "m", metric: "tts_characters", quantity: "5" }] }],
    ["infinite quantity", { ...good(), events: [{ model: "m", metric: "tts_characters", quantity: Infinity }] }],
    ["missing model", { ...good(), events: [{ metric: "tts_characters", quantity: 1 }] }],
    ["negative cost", { ...good(), events: [{ model: "m", metric: "tts_characters", quantity: 1, est_cost_usd: -1 }] }],
  ])("rejects %s", (_n, body) => {
    expect(validateIngestPayload(body).ok).toBe(false);
  });
  test("caps events per request", () => {
    const events = Array.from({ length: 101 }, () => ({ model: "m", metric: "tts_characters", quantity: 1 }));
    expect(validateIngestPayload({ ...good(), events }).ok).toBe(false);
  });
});
