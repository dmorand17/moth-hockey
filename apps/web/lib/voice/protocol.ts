// Wire contract between the voice agent (apps/agents/scorekeeper/src/moth_agent/tools.py) and the
// scorekeeper tab. The agent calls these RPC methods on the scorekeeper's
// participant; the tab runs the matching server action under the signed-in
// scorekeeper's session. Keep this list in sync with apps/agents/scorekeeper/src/moth_agent/tools.py:
// lib/voice/protocol.test.ts fails if they drift.

export const VOICE_TOOLS = [
  "get_game_state",
  "record_goal",
  "record_penalty",
  "start_period",
  "advance_period",
  "pause_clock",
  "resume_clock",
  "set_clock",
  "undo_last_event",
  "mark_out",
  "add_sub",
  "mark_in",
  "show_lineup",
] as const;

export type VoiceToolName = (typeof VOICE_TOOLS)[number];

export const RPC_PREFIX = "moth.";
export const rpcMethod = (tool: VoiceToolName) => `${RPC_PREFIX}${tool}`;
/** Agent → tab: one finished line of the conversation, for the game's voice log. */
export const LOG_RPC = `${RPC_PREFIX}log`;

// Push-to-talk RPCs the agent registers (names from the LiveKit manual turn
// control docs: https://docs.livekit.io/agents/logic/turns/#manual).
export const PTT_START = "start_turn";
export const PTT_END = "end_turn";
export const PTT_CANCEL = "cancel_turn";

// A fresh room per voice session: the token only dispatches the agent when it
// creates the room, so rejoining a room that hasn't closed yet left no agent.
export const roomNameForGame = (gameId: string, session: string) => `moth-game-${gameId}-${session}`;
export const scorekeeperIdentity = (userId: string) => `scorekeeper-${userId}`;

// What every tool returns to the agent, serialised as JSON. `say` is the short
// read-back the agent speaks verbatim. `ask` means nothing was written and the
// agent must ask the question and wait for the next push-to-talk turn.
export type ToolResult =
  | { ok: true; say: string; data?: unknown }
  | { ok: false; ask: string; candidates?: string[] }
  | { ok: false; error: string };

export type GoalArgs = {
  team?: string | null;
  scorer: string;
  assists?: string[] | null;
};

export type PenaltyArgs = {
  team?: string | null; // team that committed the penalty
  offender: string;
  penalty: string;
  shot_taker?: string | null; // player on the other team who takes the penalty shot
  shot_result?: "goal" | "saved" | null;
};

export const isVoiceTool = (s: string): s is VoiceToolName =>
  (VOICE_TOOLS as readonly string[]).includes(s);
