import { describe, expect, test } from "bun:test";
import { estimateCostUsd, findPrice, roundUsd, type PriceRow } from "./cost";

const prices: PriceRow[] = [
  { model: "openai/gpt-4.1-mini", unit: "llm_input_tokens", usd_per_unit: 0.0000004, effective_from: "2026-01-01" },
  { model: "openai/gpt-4.1-mini", unit: "llm_input_tokens", usd_per_unit: 0.0000008, effective_from: "2026-12-01" },
  { model: "deepgram/nova-3", unit: "stt_audio_seconds", usd_per_unit: 0.00008, effective_from: "2026-01-01" },
  { model: "cartesia/sonic-3", unit: "tts_characters", usd_per_unit: 0.00005, effective_from: "2026-01-01" },
  { model: "livekit/agent-session", unit: "agent_session_minutes", usd_per_unit: 0.01, effective_from: "2026-01-01" },
];
const at = new Date("2026-06-01T12:00:00Z");

describe("estimateCostUsd", () => {
  test("agent minutes: 60 min at $0.01", () => {
    expect(estimateCostUsd(prices, "livekit/agent-session", "agent_session_minutes", 60, at)).toBeCloseTo(0.6, 10);
  });
  test("STT: one hour of audio at Nova-3 ($0.0048/min)", () => {
    expect(estimateCostUsd(prices, "deepgram/nova-3", "stt_audio_seconds", 3600, at)).toBeCloseTo(0.288, 8);
  });
  test("TTS: 10k chars at $50/1M", () => {
    expect(estimateCostUsd(prices, "cartesia/sonic-3", "tts_characters", 10_000, at)).toBeCloseTo(0.5, 8);
  });
  test("LLM: 1M tokens at $0.40/1M", () => {
    expect(estimateCostUsd(prices, "openai/gpt-4.1-mini", "llm_input_tokens", 1_000_000, at)).toBeCloseTo(0.4, 8);
  });
  test("unknown model or unit is unpriced (null), not zero", () => {
    expect(estimateCostUsd(prices, "acme/none", "llm_input_tokens", 10, at)).toBeNull();
    expect(estimateCostUsd(prices, "deepgram/nova-3", "tts_characters", 10, at)).toBeNull();
  });
  test("zero quantity costs zero", () => {
    expect(estimateCostUsd(prices, "deepgram/nova-3", "stt_audio_seconds", 0, at)).toBe(0);
  });
});

describe("findPrice", () => {
  test("uses the newest price effective on the event day", () => {
    expect(findPrice(prices, "openai/gpt-4.1-mini", "llm_input_tokens", at)?.usd_per_unit).toBe(0.0000004);
    expect(findPrice(prices, "openai/gpt-4.1-mini", "llm_input_tokens", new Date("2026-12-02T00:00:00Z"))?.usd_per_unit).toBe(0.0000008);
  });
  test("ignores prices that start in the future", () => {
    expect(findPrice(prices, "deepgram/nova-3", "stt_audio_seconds", new Date("2025-01-01T00:00:00Z"))).toBeNull();
  });
  test("matches a model reported without its provider prefix", () => {
    expect(findPrice(prices, "nova-3", "stt_audio_seconds", at)?.model).toBe("deepgram/nova-3");
  });
  test("prefers an exact match over the suffix fallback", () => {
    const p = [...prices, { model: "other/nova-3", unit: "stt_audio_seconds", usd_per_unit: 1, effective_from: "2026-01-01" }];
    expect(findPrice(p, "other/nova-3", "stt_audio_seconds", at)?.usd_per_unit).toBe(1);
  });
});

test("roundUsd trims float noise to 8 decimals", () => {
  expect(roundUsd(0.1 + 0.2)).toBe(0.3);
  expect(roundUsd(1.234567891234)).toBe(1.23456789);
});
