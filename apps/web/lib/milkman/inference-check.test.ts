import { describe, expect, test } from "bun:test";
import { readTtsMessage, pcmToWav, ttsRequestMessages, llmRequestBody, inferenceUrl } from "./inference-check";

test("ttsRequestMessages opens a session with no silent fallback, sends the line, flushes", () => {
  const [create, text, flush] = ttsRequestMessages("inworld/inworld-tts-2", "Edward", "Hello.");
  expect(create).toEqual({
    type: "session.create",
    sample_rate: "24000",
    encoding: "pcm_s16le",
    extra: {},
    model: "inworld/inworld-tts-2",
    voice: "Edward",
    fallback: { models: [], disable_system_default_fallback: true },
  });
  expect(text).toEqual({
    type: "input_transcript",
    transcript: "Hello. ",
    generation_config: { model: "inworld/inworld-tts-2", voice: "Edward" },
    extra: {},
  });
  expect(flush).toEqual({ type: "session.flush" });
});

describe("readTtsMessage", () => {
  test("audio, done, and errors", () => {
    expect(readTtsMessage('{"type":"output_audio","audio":"AQID"}')).toEqual({ kind: "audio", bytes: new Uint8Array([1, 2, 3]) });
    expect(readTtsMessage('{"type":"done"}')).toEqual({ kind: "done" });
    expect(readTtsMessage('{"type":"error","data":"provider not supported"}')).toEqual({ kind: "error", message: "provider not supported" });
    expect(readTtsMessage('{"type":"fallback_activated"}')).toEqual({ kind: "error", message: "The model failed and LiveKit switched to a fallback." });
    expect(readTtsMessage('{"type":"session.created"}')).toBeNull();
    expect(readTtsMessage("not json")).toBeNull();
  });
});

test("pcmToWav writes a 16-bit mono header over the joined samples", () => {
  const wav = pcmToWav([new Uint8Array([1, 2]), new Uint8Array([3, 4])], 24000);
  expect(wav.length).toBe(44 + 4);
  expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
  expect(new TextDecoder().decode(wav.slice(8, 12))).toBe("WAVE");
  const view = new DataView(wav.buffer);
  expect(view.getUint32(24, true)).toBe(24000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(4);
  expect([...wav.slice(44)]).toEqual([1, 2, 3, 4]);
});

test("llmRequestBody asks for a few tokens", () => {
  expect(llmRequestBody("openai/gpt-5.4-mini")).toEqual({
    model: "openai/gpt-5.4-mini",
    messages: [{ role: "user", content: "Reply with the word ok." }],
    max_completion_tokens: 5,
  });
});

test("inferenceUrl follows the agent's rule", () => {
  expect(inferenceUrl({})).toBe("https://agent-gateway.livekit.cloud/v1");
  expect(inferenceUrl({ LIVEKIT_INFERENCE_URL: "https://x.example/v1" })).toBe("https://x.example/v1");
});
