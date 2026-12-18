import "server-only";
import { revalidatePath } from "next/cache";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  advancePeriodCore,
  recordGoalCore,
  recordPenaltyCore,
  setClockCore,
  undoEventCore,
  type ScoringClient,
} from "@/lib/scoring/live";
import type { ActionResult } from "@/lib/action-result";
import type { VoiceContext } from "@/lib/voice/commands";
import type { GameSummary, ScoringBackend } from "./tools";

// Service-role backend for the MCP server. Only constructed by
// app/api/mcp/route.ts AFTER the bearer token check. The write functions
// refuse anything but a live game (lib/scoring/live.ts).

type Name = { first_name: string; last_name: string };
const full = (p: Name) => `${p.first_name} ${p.last_name}`;

function revalidating(gameId: string, res: ActionResult): ActionResult {
  if (res.ok) {
    revalidatePath(`/score/${gameId}`);
    revalidatePath(`/games/${gameId}`);
  }
  return res;
}

export function createServiceBackend(): ScoringBackend {
  const sb = () => createSupabaseServiceClient() as unknown as ScoringClient;

  return {
    async listGames() {
      const now = Date.now();
      const from = new Date(now - 2 * 86400_000).toISOString();
      const to = new Date(now + 7 * 86400_000).toISOString();
      const { data, error } = await sb()
        .from("games")
        .select("id, status, scheduled_at, home_score, away_score, home_team:home_team_id(name), away_team:away_team_id(name)")
        .or(`status.eq.live,and(scheduled_at.gte."${from}",scheduled_at.lte."${to}")`)
        .order("scheduled_at", { ascending: true })
        .limit(30);
      if (error) throw new Error(error.message);
      type Row = {
        id: string;
        status: GameSummary["status"];
        scheduled_at: string;
        home_score: number;
        away_score: number;
        home_team: { name: string };
        away_team: { name: string };
      };
      return ((data ?? []) as unknown as Row[]).map((g) => ({
        id: g.id,
        status: g.status,
        scheduledAt: g.scheduled_at,
        home: g.home_team.name,
        away: g.away_team.name,
        homeScore: g.home_score,
        awayScore: g.away_score,
      }));
    },

    async loadContext(gameId) {
      const supabase = sb();
      const { data: g, error } = await supabase
        .from("games")
        .select("id, status, season_id, home_team_id, away_team_id, home_score, away_score, period, clock_seconds, home_team:home_team_id(name), away_team:away_team_id(name)")
        .eq("id", gameId)
        .single();
      if (error || !g) return { ok: false, error: error?.message ?? "Game not found." };
      type G = {
        id: string; status: string; season_id: string; home_team_id: string; away_team_id: string;
        home_score: number; away_score: number; period: number; clock_seconds: number;
        home_team: { name: string }; away_team: { name: string };
      };
      const game = g as unknown as G;
      if (game.status !== "live") return { ok: false, error: `Game is ${game.status}; not editable.` };

      const [apps, tps, evs] = await Promise.all([
        supabase.from("game_appearances").select("team_id, player:player_id(id, first_name, last_name)").eq("game_id", gameId),
        supabase
          .from("team_players")
          .select("player_id, position, jersey_number")
          .eq("season_id", game.season_id)
          .in("team_id", [game.home_team_id, game.away_team_id]),
        supabase
          .from("game_events")
          .select("id, type, team_id, period, clock_seconds, penalty_type, penalty_shot_result, scorer:player_id(first_name, last_name)")
          .eq("game_id", gameId)
          .order("period", { ascending: false })
          .order("clock_seconds", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      if (apps.error) return { ok: false, error: apps.error.message };
      if (tps.error) return { ok: false, error: tps.error.message };
      if (evs.error) return { ok: false, error: evs.error.message };

      const meta = new Map<string, { position: "forward" | "defense" | "goalie"; number: number | null }>();
      for (const t of (tps.data ?? []) as { player_id: string; position: "forward" | "defense" | "goalie"; jersey_number: number | null }[]) {
        meta.set(t.player_id, { position: t.position, number: t.jersey_number });
      }
      type App = { team_id: string; player: { id: string } & Name };
      const appRows = (apps.data ?? []) as unknown as App[];
      const roster = (teamId: string) =>
        appRows
          .filter((a) => a.team_id === teamId)
          .map((a) => ({
            id: a.player.id,
            name: full(a.player),
            number: meta.get(a.player.id)?.number ?? null,
            position: meta.get(a.player.id)?.position ?? ("forward" as const),
          }));
      type Ev = {
        id: string; type: "goal" | "penalty"; team_id: string; period: number; clock_seconds: number;
        penalty_type: string | null; penalty_shot_result: "goal" | "saved" | null; scorer: Name | null;
      };

      const ctx: VoiceContext = {
        gameId,
        home: { id: game.home_team_id, name: game.home_team.name },
        away: { id: game.away_team_id, name: game.away_team.name },
        homeRoster: roster(game.home_team_id),
        awayRoster: roster(game.away_team_id),
        homeScore: game.home_score,
        awayScore: game.away_score,
        period: game.period,
        clockSeconds: game.clock_seconds,
        running: false,
        events: ((evs.data ?? []) as unknown as Ev[]).map((e) => ({
          id: e.id,
          type: e.type,
          team_id: e.team_id,
          period: e.period,
          clock_seconds: e.clock_seconds,
          scorer_name: e.scorer ? full(e.scorer) : null,
          penalty_type: e.penalty_type,
          penalty_shot_result: e.penalty_shot_result,
        })),
      };
      return { ok: true, ctx };
    },

    recordGoal: async (input) => revalidating(input.gameId, await recordGoalCore(sb(), input)),
    recordPenalty: async (input) => revalidating(input.gameId, await recordPenaltyCore(sb(), input)),
    advancePeriod: async (input) => revalidating(input.gameId, await advancePeriodCore(sb(), input)),
    undoEvent: async (input) => revalidating(input.gameId, await undoEventCore(sb(), input)),
    setClock: async (input) => revalidating(input.gameId, await setClockCore(sb(), input)),
  };
}
