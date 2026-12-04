// Scorekeeping tools for the MCP server (app/api/mcp/route.ts). The tool layer
// is pure: the backend (lib/mcp/backend.ts) is injected, so tests run without
// Supabase. Name and number resolution, validation, and read-backs are shared
// with the voice agent through lib/voice/commands.ts, and the writes are the
// same lib/scoring/live.ts functions the scorekeeper's buttons use.
//
// MCP on Vercel is stateless, so there is no server-side "current game": each
// tool takes an optional game_id, and without one it uses the only live game.
// There is no browser clock either: events take the clock the caller gives,
// or the game's last saved clock.

import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import {
  planGoal,
  planPenalty,
  runVoiceTool,
  type RecordGoalInput,
  type RecordPenaltyInput,
  type VoiceContext,
} from "@/lib/voice/commands";
import type { ToolResult } from "@/lib/voice/protocol";
import { formatClock } from "@/lib/format";

export type GameSummary = {
  id: string;
  status: "scheduled" | "live" | "final";
  scheduledAt: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
};

export type ScoringBackend = {
  listGames: () => Promise<GameSummary[]>;
  /** Live game context with the last saved period and clock; running is always false. */
  loadContext: (gameId: string) => Promise<{ ok: true; ctx: VoiceContext } | { ok: false; error: string }>;
  recordGoal: (input: RecordGoalInput) => Promise<ActionResult>;
  recordPenalty: (input: RecordPenaltyInput) => Promise<ActionResult>;
  advancePeriod: (input: { gameId: string }) => Promise<ActionResult>;
  undoEvent: (input: { gameId: string; eventId: string }) => Promise<ActionResult>;
  setClock: (input: { gameId: string; clockSeconds: number; period?: number }) => Promise<ActionResult>;
};

const gameId = z.string().uuid().optional().describe("Game id from list_games. Optional when exactly one game is live.");
const clock = z
  .string()
  .optional()
  .describe('Game clock remaining in the period, "mm:ss" (for example "8:41"). Defaults to the last saved clock.');
const period = z
  .number()
  .int()
  .min(1)
  .max(4)
  .optional()
  .describe("Period 1-3, or 4 for overtime. Defaults to the current period.");

export const TOOL_SCHEMAS = {
  list_games: z.object({}),
  select_game: z.object({
    game_id: z.string().uuid().optional(),
    teams: z.string().optional().describe('Team names to find a game by, for example "Blue Yellow".'),
  }),
  get_game_state: z.object({ game_id: gameId }),
  record_goal: z.object({
    game_id: gameId,
    team: z.string().optional().describe('Scoring team, for example "Blue". Optional if the scorer is unique.'),
    scorer: z.string().describe('Scorer by jersey number or name, for example "12" or "Morand".'),
    assists: z.array(z.string()).max(2).optional().describe("Up to two assists, by number or name."),
    period,
    clock,
  }),
  record_penalty: z.object({
    game_id: gameId,
    team: z.string().optional().describe("Team that committed the penalty."),
    offender: z.string().describe("Player who committed the penalty, by number or name."),
    penalty: z.string().describe('Infraction, for example "tripping" or "high sticking".'),
    shot_taker: z.string().describe("Player on the other team who took the penalty shot."),
    shot_result: z.enum(["goal", "saved"]),
    period,
    clock,
  }),
  start_period: z.object({ game_id: gameId, clock }),
  advance_period: z.object({ game_id: gameId }),
  pause_clock: z.object({ game_id: gameId, clock }),
  resume_clock: z.object({ game_id: gameId, clock }),
  undo_last_event: z.object({ game_id: gameId }),
} as const;

export type McpToolName = keyof typeof TOOL_SCHEMAS;

export const TOOL_DESCRIPTIONS: Record<McpToolName, string> = {
  list_games: "List live games, upcoming games this week, and games that finished in the last two days, with their ids.",
  select_game:
    "Find a game by id or team names and confirm it. The server keeps no session, so pass the returned game_id to later calls.",
  get_game_state: "Score, period, last saved clock, rosters with jersey numbers, and recent events for a live game.",
  record_goal: "Record a goal on a live game. Players are matched by number or name against the checked-in roster.",
  record_penalty: "Record a penalty and its penalty shot on a live game. The shot taker is on the other team.",
  start_period: "Puck drop. Saves the clock if given. The running clock itself lives on the scorekeeper screen.",
  advance_period: "End the current period and move to the next (third to overtime only if tied). Resets the clock.",
  pause_clock: "Save the clock at a whistle. Pass the clock shown on the scoreboard.",
  resume_clock: "Restart after a whistle. Saves the clock if given; the running clock lives on the scorekeeper screen.",
  undo_last_event: "Delete the most recent goal or penalty and reverse its score.",
};

export function parseClock(s: string | undefined): number | null | "invalid" {
  if (s === undefined || s.trim() === "") return null;
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(s.trim());
  if (!m) return "invalid";
  return Number(m[1]) * 60 + Number(m[2]);
}

type Args = Record<string, unknown>;

async function pickGame(
  backend: ScoringBackend,
  id: unknown,
): Promise<{ ok: true; ctx: VoiceContext } | { ok: false; result: ToolResult }> {
  let gid = typeof id === "string" && id ? id : null;
  if (!gid) {
    const live = (await backend.listGames()).filter((g) => g.status === "live");
    if (live.length === 1) gid = live[0].id;
    else {
      return {
        ok: false,
        result: {
          ok: false,
          error: live.length === 0 ? "No game is live. Start the game on the scorekeeper screen first." : "More than one game is live. Pass game_id (see list_games).",
        },
      };
    }
  }
  const loaded = await backend.loadContext(gid);
  return loaded.ok ? loaded : { ok: false, result: { ok: false, error: loaded.error } };
}

// Apply a caller's period/clock to the context that stamps events.
function stamped(ctx: VoiceContext, args: Args): { ok: true; ctx: VoiceContext } | { ok: false; result: ToolResult } {
  const c = parseClock(typeof args.clock === "string" ? args.clock : undefined);
  if (c === "invalid") return { ok: false, result: { ok: false, error: 'Clock must be "mm:ss".' } };
  const p = typeof args.period === "number" ? args.period : null;
  if (p !== null && p > ctx.period) return { ok: false, result: { ok: false, error: `The game is only in period ${ctx.period}.` } };
  return { ok: true, ctx: { ...ctx, clockSeconds: c ?? ctx.clockSeconds, period: p ?? ctx.period } };
}

const noRunning = () => {};

export async function runMcpTool(name: McpToolName, args: Args, backend: ScoringBackend): Promise<ToolResult> {
  if (name === "list_games") {
    const games = await backend.listGames();
    return { ok: true, say: `${games.length} game${games.length === 1 ? "" : "s"}.`, data: games };
  }

  if (name === "select_game") {
    const games = await backend.listGames();
    let match: GameSummary[] = [];
    if (typeof args.game_id === "string") match = games.filter((g) => g.id === args.game_id);
    else if (typeof args.teams === "string") {
      const words = args.teams.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      match = games.filter((g) => words.every((w) => `${g.home} ${g.away}`.toLowerCase().includes(w)));
      const live = match.filter((g) => g.status === "live");
      if (live.length > 0) match = live;
    }
    if (match.length !== 1) {
      return { ok: false, ask: match.length === 0 ? "No matching game. Call list_games." : "Several games match. Which game_id?", candidates: match.map((g) => g.id) };
    }
    const g = match[0];
    return { ok: true, say: `Selected ${g.away} at ${g.home} (${g.status}). Pass game_id ${g.id} to later calls.`, data: g };
  }

  const picked = await pickGame(backend, args.game_id);
  if (!picked.ok) return picked.result;
  const ctx = picked.ctx;
  // Lineup changes are voice-only for now; the MCP server doesn't expose them.
  const noLineup = async () => ({ ok: false as const, error: "Lineup changes aren't available here." });
  const deps = {
    ...backend,
    setRunning: noRunning,
    applyClock: noRunning,
    addToLineup: noLineup,
    removeFromLineup: noLineup,
    createPlayer: noLineup,
    showLineup: () => {},
  };

  switch (name) {
    case "get_game_state":
    case "advance_period":
    case "undo_last_event":
      return runVoiceTool(name, args, ctx, deps);

    case "record_goal": {
      const s = stamped(ctx, args);
      if (!s.ok) return s.result;
      const plan = planGoal(s.ctx, {
        team: typeof args.team === "string" ? args.team : null,
        scorer: typeof args.scorer === "string" ? args.scorer : "",
        assists: Array.isArray(args.assists) ? args.assists.map(String) : null,
      });
      if (!plan.ok) return plan.result;
      const res = await backend.recordGoal(plan.input);
      return res.ok ? { ok: true, say: plan.say } : { ok: false, error: res.error };
    }

    case "record_penalty": {
      const s = stamped(ctx, args);
      if (!s.ok) return s.result;
      const result = args.shot_result === "goal" || args.shot_result === "saved" ? args.shot_result : null;
      const plan = planPenalty(s.ctx, {
        team: typeof args.team === "string" ? args.team : null,
        offender: typeof args.offender === "string" ? args.offender : "",
        penalty: typeof args.penalty === "string" ? args.penalty : "",
        shot_taker: typeof args.shot_taker === "string" ? args.shot_taker : null,
        shot_result: result,
      });
      if (!plan.ok) return plan.result;
      const res = await backend.recordPenalty(plan.input);
      return res.ok ? { ok: true, say: plan.say } : { ok: false, error: res.error };
    }

    case "start_period":
    case "pause_clock":
    case "resume_clock": {
      const c = parseClock(typeof args.clock === "string" ? args.clock : undefined);
      if (c === "invalid") return { ok: false, error: 'Clock must be "mm:ss".' };
      if (c !== null) {
        const res = await backend.setClock({ gameId: ctx.gameId, clockSeconds: c, period: ctx.period });
        if (!res.ok) return { ok: false, error: res.error };
      }
      const at = formatClock(c ?? ctx.clockSeconds);
      const verb = name === "pause_clock" ? "Clock saved at" : name === "start_period" ? "Period started at" : "Clock resumed at";
      return {
        ok: true,
        say: `${verb} ${at}. The running clock is kept on the scorekeeper screen.`,
      };
    }
  }
}
