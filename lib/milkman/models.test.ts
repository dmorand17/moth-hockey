import { describe, expect, test } from "bun:test";
import { DEFAULT_MODELS, envDefaults, isAllowed, OPTIONS, resolveModels, STT_MODELS } from "./models";
import { parseSaveInput } from "./settings";

describe("allowlist", () => {
  test("includes the requested STT models and the env defaults, all verified", () => {
    const ids = STT_MODELS.map((o) => o.id);
    for (const id of ["deepgram/nova-3", "meta/muse-voice-transcribe-1.0", "assemblyai/universal-3-6-pro", "cartesia/ink-whisper"]) {
      expect(ids).toContain(id);
    }
    expect(isAllowed("stt", DEFAULT_MODELS.stt)).toBe(true);
    expect(isAllowed("llm", DEFAULT_MODELS.llm)).toBe(true);
    expect(isAllowed("tts", DEFAULT_MODELS.tts)).toBe(true);
    expect(isAllowed("ttsVoice", DEFAULT_MODELS.ttsVoice)).toBe(true);
    for (const opts of Object.values(OPTIONS)) {
      expect(opts.every((o) => o.verified)).toBe(true);
    }
  });
  test("rejects arbitrary model strings", () => {
    expect(isAllowed("stt", "evil/pwn")).toBe(false);
    expect(isAllowed("llm", "openai/gpt-4.1-mini ")).toBe(false);
    expect(isAllowed("ttsVoice", "fishaudio/s2.1-pro:536d3a5e000945adb7038665781a4aca")).toBe(false);
  });
});

describe("resolveModels", () => {
  test("falls back to defaults and drops unknown ids", () => {
    const base = envDefaults({});
    expect(resolveModels(null, base)).toEqual(base);
    expect(resolveModels({ stt: "cartesia/ink-whisper", llm: "nope" }, base)).toEqual({
      ...base,
      stt: "cartesia/ink-whisper",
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
  test("rejects anything not on the allowlist", () => {
    expect(parseSaveInput({ stt: "openai/gpt-4.1-mini" })).toEqual({
      ok: false,
      error: "That stt model isn't on the allowlist.",
    });
  });
});
