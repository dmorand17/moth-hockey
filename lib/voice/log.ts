// Turns what the scorekeeper tab sends about a voice session into rows for the
// game_voice_log table. The input comes from the browser, so every field is
// re-checked and size-capped here; RLS limits who can write at all.

import { VOICE_TOOLS } from "./protocol";

export type VoiceLogEntry =
  | { kind: "user" | "agent"; text: string }
  | { kind: "tool"; tool: string; args: unknown; result: unknown };

export type VoiceLogRow = {
  game_id: string;
  kind: "user" | "agent" | "tool";
  text: string;
  tool: string | null;
  args: unknown;
  result: unknown;
};

const MAX_ENTRIES = 20;
const MAX_TEXT = 2000;
const MAX_JSON = 4000;
const UUID = /^[0-9a-f-]{36}$/i;

// Keep a JSON payload only if it is small; a huge game-state dump is noise.
function capJson(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  const s = JSON.stringify(v);
  return s !== undefined && s.length <= MAX_JSON ? JSON.parse(s) : { truncated: true };
}

export function toVoiceLogRows(gameId: string, entries: unknown[]): VoiceLogRow[] {
  if (!UUID.test(gameId)) return [];
  const rows: VoiceLogRow[] = [];
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    if (!e || typeof e !== "object") continue;
    const { kind, text, tool, args, result } = e as Record<string, unknown>;
    if (kind === "user" || kind === "agent") {
      const t = typeof text === "string" ? text.trim().slice(0, MAX_TEXT) : "";
      if (t) rows.push({ game_id: gameId, kind, text: t, tool: null, args: null, result: null });
    } else if (kind === "tool" && typeof tool === "string" && (VOICE_TOOLS as readonly string[]).includes(tool)) {
      rows.push({ game_id: gameId, kind, text: "", tool, args: capJson(args), result: capJson(result) });
    }
  }
  return rows;
}
