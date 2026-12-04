import { describe, expect, test } from "bun:test";
import { DEFAULT_MODELS, envDefaults, isValidId, OPTIONS, resolveModels, STT_MODELS } from "./models";
import { parseSaveInput } from "./settings";

describe("suggestions", () => {
  test("include the requested STT models and the env defaults, all verified", () => {
    const ids = STT_MODELS.map((o) => o.id);
    for (const id of ["deepgram/nova-3", "meta/muse-voice-transcribe-1.0", "assemblyai/universal-3-6-pro", "cartesia/ink-whisper"]) {
      expect(ids).toContain(id);
    }
    for (const opts of Object.values(OPTIONS)) {
      expect(opts.every((o) => o.verified)).toBe(true);
    }
  });
});

describe("isValidId", () => {
  test("accepts any well-formed id, on the suggestion list or not", () => {
    expect(isValidId("stt", DEFAULT_MODELS.stt)).toBe(true);
    expect(isValidId("tts", "inworld/inworld-tts-2")).toBe(true);
    expect(isValidId("llm", "openai/gpt-5.4-mini")).toBe(true);
    expect(isValidId("ttsVoice", "Edward")).toBe(true);
    expect(isValidId("ttsVoice", "a167e0f3-df7e-4d52-a9c3-f949145efdab")).toBe(true);
    expect(isValidId("sttLanguage", "en-US")).toBe(true);
  });
  test("rejects malformed ids", () => {
    expect(isValidId("stt", "not-a-model")).toBe(false);
    expect(isValidId("llm", "openai/gpt-4.1-mini ")).toBe(false);
    expect(isValidId("tts", "fishaudio/s2.1-pro:536d3a5e000945adb7038665781a4aca")).toBe(false);
    expect(isValidId("ttsVoice", "fishaudio/s2.1-pro:536d")).toBe(false);
    expect(isValidId("ttsVoice", "x".repeat(81))).toBe(false);
    expect(isValidId("sttLanguage", "english")).toBe(false);
    expect(isValidId("llm", "a/b?c=<script>")).toBe(false);
  });
});

describe("resolveModels", () => {
  test("falls back to defaults and drops unknown ids", () => {
    const base = envDefaults({});
    expect(resolveModels(null, base)).toEqual(base);
    expect(resolveModels({ stt: "acme/new-stt", llm: "nope" }, base)).toEqual({
      ...base,
      stt: "acme/new-stt",
    });
  });
  test("ignores an invalid env override", () => {
    expect(envDefaults({ MILKMAN_STT_MODEL: "not-real" }).stt).toBe(DEFAULT_MODELS.stt);
    expect(envDefaults({ MILKMAN_STT_MODEL: "assemblyai/universal-3-6-pro" }).stt).toBe("assemblyai/universal-3-6-pro");
  });
});

describe("parseSaveInput", () => {
  test("accepts allowlisted ids and treats empty as default", () => {
    const r = parseSaveInput({ stt: "cartesia/ink-whisper", llm: "  ", tts: "fishaudio/s3-pro" });
    expect(r).toEqual({
      ok: true,
      row: { stt_model: "cartesia/ink-whisper", llm_model: null, tts_model: "fishaudio/s3-pro" },
    });
  });
  test("accepts a model that isn't suggested, rejects a malformed one", () => {
    expect(parseSaveInput({ tts: "inworld/inworld-tts-2", ttsVoice: "Edward" })).toEqual({
      ok: true,
      row: { tts_model: "inworld/inworld-tts-2", tts_voice: "Edward" },
    });
    expect(parseSaveInput({ stt: "nova 3" })).toEqual({
      ok: false,
      error: "Speech to text should look like provider/model, for example deepgram/nova-3.",
    });
  });
});
