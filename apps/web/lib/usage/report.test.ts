import { describe, expect, test } from "bun:test";
import { eventsFromModelUsage, modelLabel, reportSessionUsage } from "./report";
import { eventsFromAiSdkUsage } from "./ai-sdk";

const usage = [
  { type: "llm_usage", provider: "livekit", model: "openai/gpt-4.1-mini", inputTokens: 1000, inputCachedTokens: 400, outputTokens: 50 },
  { type: "stt_usage", provider: "livekit", model: "deepgram/nova-3", audioDurationMs: 90_000 },
  { type: "tts_usage", provider: "livekit", model: "cartesia/sonic-3", charactersCount: 120, audioDurationMs: 8_000 },
  { type: "interruption_usage", provider: "livekit", model: "adaptive" },
] as const;

describe("eventsFromModelUsage", () => {
  const ev = eventsFromModelUsage(usage);
  const q = (metric: string) => ev.find((e) => e.metric === metric)?.quantity;
  test("splits LLM input into uncached + cached", () => {
    expect(q("llm_input_tokens")).toBe(600);
    expect(q("llm_cached_tokens")).toBe(400);
    expect(q("llm_output_tokens")).toBe(50);
  });
  test("converts ms to seconds for STT/TTS", () => {
    expect(q("stt_audio_seconds")).toBe(90);
    expect(q("tts_audio_seconds")).toBe(8);
    expect(q("tts_characters")).toBe(120);
  });
  test("ignores unrelated usage types and drops zero rows", () => {
    expect(ev.some((e) => e.model === "adaptive")).toBe(false);
    expect(eventsFromModelUsage([{ type: "stt_usage", provider: "x", model: "y", audioDurationMs: 0 }])).toEqual([]);
  });
});

test("modelLabel keeps inference ids and prefixes bare plugin models", () => {
  expect(modelLabel("livekit", "deepgram/nova-3")).toBe("deepgram/nova-3");
  expect(modelLabel("deepgram", "nova-3")).toBe("deepgram/nova-3");
  expect(modelLabel("livekit", "nova-3")).toBe("nova-3");
});

describe("reportSessionUsage", () => {
  test("posts events + agent minutes with the bearer token and never throws", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await reportSessionUsage({ url: "https://x/api", token: "t".repeat(32), source: "milkman", sessionId: "s1", sessionMs: 120_000, modelUsage: [...usage], fetchImpl });
    expect(r.ok).toBe(true);
    const body = JSON.parse(String(seen!.init.body));
    expect(body.source).toBe("milkman");
    expect(body.events.find((e: { metric: string }) => e.metric === "agent_session_minutes").quantity).toBe(2);
    expect((seen!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${"t".repeat(32)}`);

    const failing = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const bad = await reportSessionUsage({ url: "u", token: "t", source: "other", sessionId: "s", sessionMs: 1000, modelUsage: [], fetchImpl: failing });
    expect(bad.ok).toBe(false);
  });
  test("sends nothing when there is no usage", async () => {
    const r = await reportSessionUsage({ url: "u", token: "t", source: "other", sessionId: "s", modelUsage: [] });
    expect(r.ok).toBe(true);
  });
});

describe("eventsFromAiSdkUsage", () => {
  test("handles v5 usage with cached tokens", () => {
    const ev = eventsFromAiSdkUsage("openai/gpt-4.1-mini", { inputTokens: 100, outputTokens: 20, cachedInputTokens: 30 });
    expect(ev.map((e) => [e.metric, e.quantity])).toEqual([
      ["llm_input_tokens", 70],
      ["llm_cached_tokens", 30],
      ["llm_output_tokens", 20],
    ]);
  });
  test("accepts v4 field names", () => {
    expect(eventsFromAiSdkUsage("m", { promptTokens: 5, completionTokens: 7 }).length).toBe(2);
  });
});
