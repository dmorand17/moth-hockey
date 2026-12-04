// Load and save the one-row milkman_settings table. Unknown or missing values
// fall back to env / code defaults. The token route uses this so a change takes
// effect on the next session with no agent redeploy.
import type { MilkmanModels } from "./models";
import { isValidId, type ModelSlot, resolveModels } from "./models";

export type SettingsRow = Partial<MilkmanModels>;

// `from` is the Supabase client; typed loosely so the token route and tests can pass a fake.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any };

const COLS = "stt_model, stt_language, llm_model, tts_model, tts_voice";

function fromRow(row: Record<string, unknown> | null): SettingsRow | null {
  if (!row) return null;
  return {
    stt: typeof row.stt_model === "string" ? row.stt_model : undefined,
    sttLanguage: typeof row.stt_language === "string" ? row.stt_language : undefined,
    llm: typeof row.llm_model === "string" ? row.llm_model : undefined,
    tts: typeof row.tts_model === "string" ? row.tts_model : undefined,
    ttsVoice: typeof row.tts_voice === "string" ? row.tts_voice : undefined,
  };
}

/** Never throws: a missing table or a failed read means "use the defaults". */
export async function loadSavedSettings(client: Client): Promise<SettingsRow | null> {
  try {
    const { data } = await client.from("milkman_settings").select(COLS).eq("id", 1).maybeSingle();
    return fromRow(data);
  } catch (e) {
    console.error("[milkman] failed to load settings", e);
    return null;
  }
}

export async function loadEffectiveModels(client: Client): Promise<MilkmanModels> {
  return resolveModels(await loadSavedSettings(client));
}

export type SaveInput = Partial<Record<ModelSlot, string | null>>;

/** Empty clears that slot so the env default applies. Malformed ids are rejected. */
export function parseSaveInput(raw: SaveInput): { ok: true; row: Record<string, string | null> } | { ok: false; error: string } {
  const keys: { slot: ModelSlot; col: string; shape: string }[] = [
    { slot: "stt", col: "stt_model", shape: "Speech to text should look like provider/model, for example deepgram/nova-3." },
    { slot: "sttLanguage", col: "stt_language", shape: "STT language should be a language code, for example en or en-US." },
    { slot: "llm", col: "llm_model", shape: "Language model should look like provider/model, for example openai/gpt-4.1-mini." },
    { slot: "tts", col: "tts_model", shape: "Text to speech should look like provider/model, for example cartesia/sonic-3." },
    { slot: "ttsVoice", col: "tts_voice", shape: "TTS voice should be the voice id or name alone, without the model, for example Edward." },
  ];
  const out: Record<string, string | null> = {};
  for (const { slot, col, shape } of keys) {
    if (!(slot in raw)) continue;
    const v = raw[slot]?.trim() ?? "";
    if (!v) {
      out[col] = null;
      continue;
    }
    if (!isValidId(slot, v)) return { ok: false, error: shape };
    out[col] = v;
  }
  return { ok: true, row: out };
}
