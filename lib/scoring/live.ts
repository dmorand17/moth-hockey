// Live-game writes shared by every scoring entry point: the scorekeeper's
// server actions (app/score/[gameId]/actions.ts), and the MCP server
// (app/api/mcp). The voice agent reaches them through the server actions.
//
// Callers own authorization: the server actions check the user's role and pass
// the user-scoped client (RLS applies); the MCP route checks its bearer token
// first and passes the service client. Each function re-checks that the game
// is live, so a service-role caller can't write to a scheduled or final game.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { dbFail, type ActionResult } from "@/lib/action-result";
import {
  clampClock,
  periodStartClock,
  validateGoal,
  validatePenalty,
  type GoalFields,
  type PenaltyFields,
} from "./validate";

export type ScoringClient = SupabaseClient<Database>;

export type LiveGame = {
  status: string;
  period: number;
  clock_seconds: number;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
  shootout_home_goals: number | null;
  shootout_away_goals: number | null;
};

export async function loadLiveGame(
  supabase: ScoringClient,
  gameId: string,
): Promise<{ ok: true; game: LiveGame } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("games")
    .select("status, period, clock_seconds, home_team_id, away_team_id, home_score, away_score, shootout_home_goals, shootout_away_goals")
    .eq("id", gameId)
    .single();
  if (error) return dbFail(error);
  if (data.status !== "live") return { ok: false, error: `This game is ${data.status === "final" ? "final" : "not live yet"}, so it can't be changed here.` };
  return { ok: true, game: data as LiveGame };
}

export async function seedClockForPeriod(supabase: ScoringClient, gameId: string, period: number): Promise<number> {
  if (period >= 4) return periodStartClock(period, null);
  const { data: gameMeta } = await supabase.from("games").select("season_id").eq("id", gameId).single();
  if (!gameMeta) return periodStartClock(period, null);
  const { data: seasonRow } = await supabase
    .from("seasons")
    .select("period_length_minutes")
    .eq("id", gameMeta.season_id)
    .single();
  return periodStartClock(period, seasonRow?.period_length_minutes);
}

// `period` scopes the write so a tick that was in flight when the period
// changed can't clobber the fresh period's reset clock.
export async function setClockCore(
  supabase: ScoringClient,
  input: { gameId: string; clockSeconds: number; period?: number },
): Promise<ActionResult> {
  const guard = await loadLiveGame(supabase, input.gameId);
  if (!guard.ok) return guard;
  let q = supabase.from("games").update({ clock_seconds: clampClock(input.clockSeconds) }).eq("id", input.gameId);
  if (input.period != null) q = q.eq("period", input.period);
  const { error } = await q;
  if (error) return dbFail(error);
  return { ok: true };
}

// 1→2→3→4(OT)→5(SO), resetting the clock for the new period.
export async function advancePeriodCore(supabase: ScoringClient, input: { gameId: string }): Promise<ActionResult> {
  const guard = await loadLiveGame(supabase, input.gameId);
  if (!guard.ok) return guard;
  const cur = guard.game.period;
  if (cur >= 5) return { ok: false, error: "Already at shootout." };
  const next = cur + 1;
  const clock = await seedClockForPeriod(supabase, input.gameId, next);
  const { error } = await supabase.from("games").update({ period: next, clock_seconds: clock }).eq("id", input.gameId);
  if (error) return dbFail(error);
  return { ok: true };
}

export async function recordGoalCore(
  supabase: ScoringClient,
  input: { gameId: string } & GoalFields,
): Promise<ActionResult> {
  const guard = await loadLiveGame(supabase, input.gameId);
  if (!guard.ok) return guard;
  const { game } = guard;
  const invalid = validateGoal(game, input);
  if (invalid) return { ok: false, error: invalid };

  const { data: inserted, error: insertErr } = await supabase.from("game_events").insert({
    game_id: input.gameId,
    type: "goal",
    team_id: input.teamId,
    period: input.period,
    clock_seconds: input.clockSeconds,
    player_id: input.scorerId,
    assist1_player_id: input.assist1Id ?? null,
    assist2_player_id: input.assist2Id ?? null,
  }).select("id").single();
  if (insertErr) return dbFail(insertErr);

  const update =
    input.teamId === game.home_team_id ? { home_score: game.home_score + 1 } : { away_score: game.away_score + 1 };
  const { error: updErr } = await supabase.from("games").update(update).eq("id", input.gameId);
  if (updErr) return dbFail(updErr);
  return { ok: true, id: inserted.id };
}

// A penalty plus its penalty shot. A made shot scores for the SHOOTING team,
// the one opposite the committing team.
export async function recordPenaltyCore(
  supabase: ScoringClient,
  input: { gameId: string } & PenaltyFields,
): Promise<ActionResult> {
  const guard = await loadLiveGame(supabase, input.gameId);
  if (!guard.ok) return guard;
  const { game } = guard;
  const invalid = validatePenalty(game, input);
  if (invalid) return { ok: false, error: invalid };

  const { data: inserted, error: insertErr } = await supabase.from("game_events").insert({
    game_id: input.gameId,
    type: "penalty",
    team_id: input.committingTeamId,
    period: input.period,
    clock_seconds: input.clockSeconds,
    player_id: input.offenderId,
    penalty_type: input.penaltyType,
    penalty_type_other: input.penaltyType === "other" ? (input.penaltyTypeOther ?? "").trim() : null,
    penalty_shot_result: input.shotResult,
    penalty_shot_taker_id: input.shotTakerId,
  }).select("id").single();
  if (insertErr) return dbFail(insertErr);

  if (input.shotResult === "goal") {
    const shootingTeamIsHome = input.committingTeamId !== game.home_team_id;
    const update = shootingTeamIsHome ? { home_score: game.home_score + 1 } : { away_score: game.away_score + 1 };
    const { error: updErr } = await supabase.from("games").update(update).eq("id", input.gameId);
    if (updErr) return dbFail(updErr);
  }
  return { ok: true, id: inserted.id };
}

// Delete one event and reverse any score it caused.
export async function undoEventCore(
  supabase: ScoringClient,
  input: { gameId: string; eventId: string },
): Promise<ActionResult> {
  const guard = await loadLiveGame(supabase, input.gameId);
  if (!guard.ok) return guard;
  const { game } = guard;

  const { data: ev, error: fetchErr } = await supabase
    .from("game_events")
    .select("id, type, team_id, penalty_shot_result")
    .eq("id", input.eventId)
    .eq("game_id", input.gameId)
    .single();
  if (fetchErr) return dbFail(fetchErr, "find that event");
  if (!ev) return { ok: false, error: "That event was already deleted." };

  // goal → the scoring team; penalty + made shot → the shooting team; saved → none.
  let scoringTeamId: string | null = null;
  if (ev.type === "goal") scoringTeamId = ev.team_id;
  else if (ev.type === "penalty" && ev.penalty_shot_result === "goal") {
    scoringTeamId = ev.team_id === game.home_team_id ? game.away_team_id : game.home_team_id;
  }

  const { error: delErr } = await supabase.from("game_events").delete().eq("id", input.eventId).eq("game_id", input.gameId);
  if (delErr) return dbFail(delErr);

  if (scoringTeamId) {
    const update =
      scoringTeamId === game.home_team_id
        ? { home_score: Math.max(0, game.home_score - 1) }
        : { away_score: Math.max(0, game.away_score - 1) };
    const { error: updErr } = await supabase.from("games").update(update).eq("id", input.gameId);
    if (updErr) return dbFail(updErr);
  }
  return { ok: true };
}
