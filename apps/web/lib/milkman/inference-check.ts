// The /admin/settings Test button: one real, tiny request to LiveKit Inference with
// the model the admin typed. An LLM must answer a few tokens; a TTS model and
// voice must return audio, which the page plays back. The system default
// fallback is off, so a bad voice fails instead of quietly using another.
// Protocol follows livekit-agents' inference/tts.py (checked against the
// gateway on 2026-12-04). Speech to text isn't tested here: it needs audio in.
import { AccessToken } from "livekit-server-sdk";

const SAMPLE_RATE = 24000;
const DEFAULT_INFERENCE_URL = "https://agent-gateway.livekit.cloud/v1";

export function inferenceUrl(env: Record<string, string | undefined> = process.env): string {
  return env.LIVEKIT_INFERENCE_URL || DEFAULT_INFERENCE_URL;
}

export function ttsRequestMessages(model: string, voice: string, text: string): object[] {
  return [
    {
      type: "session.create",
      sample_rate: String(SAMPLE_RATE),
      encoding: "pcm_s16le",
      extra: {},
      model,
      voice,
      fallback: { models: [], disable_system_default_fallback: true },
    },
    { type: "input_transcript", transcript: `${text} `, generation_config: { model, voice }, extra: {} },
    { type: "session.flush" },
  ];
}

export type TtsMessage = { kind: "audio"; bytes: Uint8Array } | { kind: "done" } | { kind: "error"; message: string };

export function readTtsMessage(raw: string): TtsMessage | null {
  let m: { type?: string; audio?: string; data?: unknown };
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (m.type === "output_audio" && typeof m.audio === "string") return { kind: "audio", bytes: Buffer.from(m.audio, "base64") };
  if (m.type === "done") return { kind: "done" };
  if (m.type === "error") return { kind: "error", message: String(m.data ?? "LiveKit returned an error.") };
  if (m.type === "fallback_activated") return { kind: "error", message: "The model failed and LiveKit switched to a fallback." };
  return null;
}

/** 16-bit mono PCM chunks as one WAV file. */
export function pcmToWav(chunks: Uint8Array[], sampleRate: number): Uint8Array {
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const wav = new Uint8Array(44 + size);
  const v = new DataView(wav.buffer);
  const ascii = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  ascii(0, "RIFF");
  v.setUint32(4, 36 + size, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, "data");
  v.setUint32(40, size, true);
  let at = 44;
  for (const c of chunks) {
    wav.set(c, at);
    at += c.length;
  }
  return wav;
}

export function llmRequestBody(model: string) {
  return { model, messages: [{ role: "user", content: "Reply with the word ok." }], max_completion_tokens: 5 };
}

export async function inferenceToken(apiKey: string, apiSecret: string): Promise<string> {
  const at = new AccessToken(apiKey, apiSecret, { identity: "admin-model-check", ttl: 60 });
  at.addInferenceGrant({ perform: true });
  return at.toJwt();
}

export type CheckResult = { ok: true; audio?: string } | { ok: false; error: string };

export async function checkLlm(jwt: string, model: string): Promise<CheckResult> {
  try {
    const res = await fetch(`${inferenceUrl()}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify(llmRequestBody(model)),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: `LiveKit said ${res.status}: ${(await res.text()).slice(0, 200)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The request failed." };
  }
}

/** Resolves with a playable WAV data URL, or the error LiveKit gave. */
export function checkTts(jwt: string, model: string, voice: string, text: string): Promise<CheckResult> {
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    const url = `${inferenceUrl().replace(/^http/, "ws")}/tts?model=${encodeURIComponent(model)}`;
    // Node's WebSocket (undici) takes headers; browsers' doesn't, which is fine: this runs on the server.
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${jwt}` } } as unknown as string[]);
    let settled = false;
    const finish = (r: CheckResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      resolve(r);
    };
    const succeed = () =>
      chunks.length > 0
        ? finish({ ok: true, audio: `data:audio/wav;base64,${Buffer.from(pcmToWav(chunks, SAMPLE_RATE)).toString("base64")}` })
        : finish({ ok: false, error: "LiveKit returned no audio." });
    const timer = setTimeout(succeed, 15_000);
    ws.onopen = () => ttsRequestMessages(model, voice, text).forEach((m) => ws.send(JSON.stringify(m)));
    ws.onerror = () => finish({ ok: false, error: "Couldn't connect to LiveKit Inference for that model." });
    ws.onclose = () => succeed();
    ws.onmessage = (ev) => {
      const m = readTtsMessage(String(ev.data));
      if (!m) return;
      if (m.kind === "audio") chunks.push(m.bytes);
      else if (m.kind === "done") succeed();
      else finish({ ok: false, error: m.message });
    };
  });
}
