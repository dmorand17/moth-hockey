"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type ActionResult, dbFail } from "@/lib/action-result";
import { formatPeriod } from "@/lib/format";
import { PENALTY_TYPES, type PenaltyType } from "./penalty-types";
import { generateAndStore } from "@/lib/write-ups/generate";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { syncAvailabilityFromLineup } from "@/lib/lineup-availability";
import { toVoiceLogRows } from "@/lib/voice/log";
import {
  advancePeriodCore,
  recordGoalCore,
  recordPenaltyCore,
  seedClockForPeriod as seedClock,
  setClockCore,
  undoEventCore,
  type ScoringClient,
} from "@/lib/scoring/live";

// The live-scoring writes live in lib/scoring/live.ts so the MCP server shares
// them. These actions add the role check, the user-scoped client (RLS), and
// cache revalidation.
const asScoring = (supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>) =>
  supabase as unknown as ScoringClient;

async function seedClockForPeriod(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  gameId: string,
  period: number,
): Promise<number> {
  return seedClock(asScoring(supabase), gameId, period);
}

type Position = "forward" | "defense" | "goalie";

// Lock availability in from the lineup. Logged, never fatal: a failure here
// must not undo a started game or a saved lineup edit.
async function lockAvailability(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  gameId: string,
) {
  const res = await syncAvailabilityFromLineup(supabase as unknown as SupabaseClient<Database>, gameId);
  if (!res.ok) console.error("[lineup-availability]", gameId, res.error);
}

// Creates a one-off player to use as a sub. Returns the new player so the
// client can stage them into the check-in list. We do NOT create a
// `team_players` row — subs are league-wide players who happened to play in
// this game; their per-season roster (if any) is unaffected.
export async function createNewSub(input: {
  firstName: string;
  lastName: string;
  position: Position;
}): Promise<
  | { ok: true; player: { id: string; first_name: string; last_name: string; position: Position } }
  | { ok: false; error: string }
> {
  await requireRole(["admin", "scorekeeper"]);
  const first = input.firstName.trim();
  const last = input.lastName.trim();
  if (!first || !last) return { ok: false, error: "First and last name required." };
  if (!["forward", "defense", "goalie"].includes(input.position)) {
    return { ok: false, error: "Invalid position." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("players")
    .insert({ first_name: first, last_name: last })
    .select("id, first_name, last_name")
    .single();
  if (error) return dbFail(error);

  return {
    ok: true,
    player: { id: data.id, first_name: data.first_name, last_name: data.last_name, position: input.position },
  };
}

// Inserts game_appearances rows for every checked player and flips the game
// to live. Validates ≥1 goalie per team server-side (defence in depth).
export async function startGame(input: {
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  // checkedIns are scoped per team because the same player could conceivably
  // sub for both teams in different games (here, only one team per game obviously).
  homeRoster: { playerId: string; position: Position; isSub: boolean }[];
  awayRoster: { playerId: string; position: Position; isSub: boolean }[];
}): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();

  const homeGoalies = input.homeRoster.filter((p) => p.position === "goalie").length;
  const awayGoalies = input.awayRoster.filter((p) => p.position === "goalie").length;
  if (homeGoalies < 1 || awayGoalies < 1) {
    return { ok: false, error: "Each team needs at least one goalie checked in." };
  }
  if (input.homeRoster.length === 0 || input.awayRoster.length === 0) {
    return { ok: false, error: "Each team needs at least one player checked in." };
  }

  // Look up the season's period length so we can seed clock_seconds correctly.
  const { data: gameRow, error: gameErr } = await supabase
    .from("games")
    .select("status, season_id")
    .eq("id", input.gameId)
    .single();
  if (gameErr) return dbFail(gameErr);
  if (gameRow.status !== "scheduled") {
    return { ok: false, error: `Game is already ${gameRow.status}; can't start.` };
  }

  const { data: seasonRow, error: seasonErr } = await supabase
    .from("seasons")
    .select("period_length_minutes")
    .eq("id", gameRow.season_id)
    .single();
  if (seasonErr) return dbFail(seasonErr);

  const appearances = [
    ...input.homeRoster.map((p) => ({
      game_id: input.gameId,
      team_id: input.homeTeamId,
      player_id: p.playerId,
      is_sub: p.isSub,
      position: p.position,
    })),
    ...input.awayRoster.map((p) => ({
      game_id: input.gameId,
      team_id: input.awayTeamId,
      player_id: p.playerId,
      is_sub: p.isSub,
      position: p.position,
    })),
  ];

  // The game is still "scheduled" (checked above), so any appearances already
  // on it are leftovers from an interrupted earlier start (insert committed,
  // then the status update or rollback never finished). They'd collide with
  // game_appearances_pkey on every retry and block the game from starting, so
  // clear them; the check-in on screen is the lineup of record.
  const { error: clearErr } = await supabase.from("game_appearances").delete().eq("game_id", input.gameId);
  if (clearErr) return dbFail(clearErr, "start the game");

  const { error: insertErr } = await supabase.from("game_appearances").insert(appearances);
  if (insertErr) return dbFail(insertErr, "start the game");

  // `.select()` so an RLS-filtered update shows up as zero rows: PostgREST
  // reports that as success, which previously left the game "scheduled" with
  // its lineup already written and the UI silently doing nothing.
  const { data: started, error: updateErr } = await supabase
    .from("games")
    .update({
      status: "live",
      period: 1,
      clock_seconds: seasonRow.period_length_minutes * 60,
    })
    .eq("id", input.gameId)
    .eq("status", "scheduled")
    .select("id");
  if (updateErr || !started?.length) {
    // Roll back the lineup so a retry doesn't collide with these rows.
    await supabase.from("game_appearances").delete().eq("game_id", input.gameId);
    return updateErr
      ? dbFail(updateErr, "start the game")
      : { ok: false, error: "Couldn't start the game. Refresh and try again." };
  }

  await lockAvailability(supabase, input.gameId);

  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  revalidatePath("/score");
  return { ok: true };
}

// Edit the lineup mid-game (live) or post-game (admin only). Diffs the
// incoming roster against current game_appearances and applies the delta.
// Players with any game_events recorded for this game can't be removed
// (would orphan their stats). Adding new subs is always allowed.
export async function updateRoster(input: {
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeRoster: { playerId: string; position: Position; isSub: boolean }[];
  awayRoster: { playerId: string; position: Position; isSub: boolean }[];
}): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient();

  // Load the game first so we can pick the right auth gate.
  const { data: gameRow, error: gameErr } = await supabase
    .from("games")
    .select("status")
    .eq("id", input.gameId)
    .single();
  if (gameErr) return dbFail(gameErr);

  if (gameRow.status === "final") {
    await requireRole(["admin"]);
  } else if (gameRow.status === "live") {
    await requireRole(["admin", "scorekeeper"]);
  } else {
    // status === "scheduled" — that's the start-game flow, not roster edit.
    return { ok: false, error: "Game hasn't started; use the check-in flow instead." };
  }

  const homeGoalies = input.homeRoster.filter((p) => p.position === "goalie").length;
  const awayGoalies = input.awayRoster.filter((p) => p.position === "goalie").length;
  if (homeGoalies < 1 || awayGoalies < 1) {
    return { ok: false, error: "Each team needs at least one goalie checked in." };
  }
  if (input.homeRoster.length === 0 || input.awayRoster.length === 0) {
    return { ok: false, error: "Each team needs at least one player checked in." };
  }

  // Current appearances and any events keyed by player_id for this game.
  const [{ data: currentApps, error: appsErr }, { data: events, error: evErr }] = await Promise.all([
    supabase
      .from("game_appearances")
      .select("player_id, team_id, is_sub, position")
      .eq("game_id", input.gameId),
    supabase
      .from("game_events")
      .select("player_id, assist1_player_id, assist2_player_id, penalty_shot_taker_id")
      .eq("game_id", input.gameId),
  ]);
  if (appsErr) return dbFail(appsErr);
  if (evErr) return dbFail(evErr);

  const involvedIds = new Set<string>();
  for (const e of events ?? []) {
    if (e.player_id) involvedIds.add(e.player_id);
    if (e.assist1_player_id) involvedIds.add(e.assist1_player_id);
    if (e.assist2_player_id) involvedIds.add(e.assist2_player_id);
    if (e.penalty_shot_taker_id) involvedIds.add(e.penalty_shot_taker_id);
  }

  const currentByKey = new Map<string, { team_id: string; is_sub: boolean }>();
  for (const a of currentApps ?? []) {
    currentByKey.set(`${a.team_id}:${a.player_id}`, { team_id: a.team_id, is_sub: a.is_sub });
  }

  const incoming = [
    ...input.homeRoster.map((p) => ({ team_id: input.homeTeamId, player_id: p.playerId, is_sub: p.isSub, position: p.position })),
    ...input.awayRoster.map((p) => ({ team_id: input.awayTeamId, player_id: p.playerId, is_sub: p.isSub, position: p.position })),
  ];
  const incomingKeys = new Set(incoming.map((a) => `${a.team_id}:${a.player_id}`));

  // Removals: in current but not incoming. Reject any whose player has events.
  const toRemove: { team_id: string; player_id: string }[] = [];
  for (const [key, row] of currentByKey) {
    if (incomingKeys.has(key)) continue;
    const playerId = key.split(":")[1];
    if (involvedIds.has(playerId)) {
      return {
        ok: false,
        error: `Can't remove a player who has events recorded. Undo their events first.`,
      };
    }
    toRemove.push({ team_id: row.team_id, player_id: playerId });
  }

  if (toRemove.length > 0) {
    // No bulk delete by composite key; loop is fine for ≲40 rows.
    for (const r of toRemove) {
      const { error: delErr } = await supabase
        .from("game_appearances")
        .delete()
        .eq("game_id", input.gameId)
        .eq("team_id", r.team_id)
        .eq("player_id", r.player_id);
      if (delErr) return dbFail(delErr);
    }
  }

  // Upsert every desired row so positions update for players who stay in the lineup.
  const { error: upsertErr } = await supabase.from("game_appearances").upsert(
    incoming.map((a) => ({ ...a, game_id: input.gameId })),
    { onConflict: "game_id,player_id" },
  );
  if (upsertErr) return dbFail(upsertErr);

  await lockAvailability(supabase, input.gameId);

  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/score/${input.gameId}/roster`);
  revalidatePath(`/games/${input.gameId}`);
  revalidatePath("/score");
  return { ok: true };
}

// Single-player lineup edits for the voice scorekeeper. Unlike updateRoster,
// these touch only the one row, so other players' positions stay as saved.

const revalidateLineup = (gameId: string) => {
  revalidatePath(`/score/${gameId}`);
  revalidatePath(`/score/${gameId}/roster`);
  revalidatePath(`/games/${gameId}`);
};

// Put a player in a live game's lineup. They count as a sub unless they're on
// that team's roster this season.
export async function addToLineup(input: {
  gameId: string;
  teamId: string;
  playerId: string;
  position: Position;
}): Promise<ActionResult> {
  if (!["forward", "defense", "goalie"].includes(input.position)) return { ok: false, error: "Invalid position." };
  const access = await ensureLiveAccess(input.gameId);
  if (!access.ok) return access;
  const { supabase, game } = access;
  if (input.teamId !== game.home_team_id && input.teamId !== game.away_team_id) {
    return { ok: false, error: "That team isn't playing in this game." };
  }

  const { data: existing, error: exErr } = await supabase
    .from("game_appearances")
    .select("team_id")
    .eq("game_id", input.gameId)
    .eq("player_id", input.playerId)
    .maybeSingle();
  if (exErr) return dbFail(exErr);
  if (existing) return { ok: false, error: "That player is already in the lineup." };

  const { data: seasonRow, error: sErr } = await supabase.from("games").select("season_id").eq("id", input.gameId).single();
  if (sErr) return dbFail(sErr);
  const { data: member, error: mErr } = await supabase
    .from("team_players")
    .select("player_id")
    .eq("season_id", seasonRow.season_id)
    .eq("team_id", input.teamId)
    .eq("player_id", input.playerId)
    .maybeSingle();
  if (mErr) return dbFail(mErr);

  const { error } = await supabase.from("game_appearances").insert({
    game_id: input.gameId,
    team_id: input.teamId,
    player_id: input.playerId,
    position: input.position,
    is_sub: !member,
  });
  if (error) return dbFail(error);

  await lockAvailability(supabase, input.gameId);
  revalidateLineup(input.gameId);
  return { ok: true };
}

// Take a player out of a live game's lineup. Refused if they have events
// recorded, or if they're the team's only goalie.
export async function removeFromLineup(input: { gameId: string; playerId: string }): Promise<ActionResult> {
  const access = await ensureLiveAccess(input.gameId);
  if (!access.ok) return access;
  const { supabase } = access;

  const [{ data: apps, error: appsErr }, { data: events, error: evErr }] = await Promise.all([
    supabase.from("game_appearances").select("player_id, team_id, position").eq("game_id", input.gameId),
    supabase
      .from("game_events")
      .select("id")
      .eq("game_id", input.gameId)
      .or(
        `player_id.eq.${input.playerId},assist1_player_id.eq.${input.playerId},assist2_player_id.eq.${input.playerId},penalty_shot_taker_id.eq.${input.playerId}`,
      )
      .limit(1),
  ]);
  if (appsErr) return dbFail(appsErr);
  if (evErr) return dbFail(evErr);

  const row = (apps ?? []).find((a) => a.player_id === input.playerId);
  if (!row) return { ok: false, error: "That player isn't in the lineup." };
  if ((events ?? []).length > 0) {
    return { ok: false, error: "Can't remove a player who has events recorded. Undo their events first." };
  }
  if (row.position === "goalie") {
    const goalies = (apps ?? []).filter((a) => a.team_id === row.team_id && a.position === "goalie");
    if (goalies.length <= 1) return { ok: false, error: "That's the team's only goalie. Add another goalie first." };
  }

  const { error } = await supabase
    .from("game_appearances")
    .delete()
    .eq("game_id", input.gameId)
    .eq("player_id", input.playerId);
  if (error) return dbFail(error);

  await lockAvailability(supabase, input.gameId);
  revalidateLineup(input.gameId);
  return { ok: true };
}

// =============================================================================
// LIVE SCORING (Wave 3)
// =============================================================================


async function ensureLiveAccess(gameId: string) {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("games")
    .select("status, period, clock_seconds, home_team_id, away_team_id, home_score, away_score, shootout_home_goals, shootout_away_goals")
    .eq("id", gameId)
    .single();
  if (error) return dbFail(error);
  if (data.status !== "live") {
    return { ok: false as const, error: `This game is ${data.status === "final" ? "final" : "not live yet"}, so it can't be changed here.` };
  }
  return { ok: true as const, supabase, game: data };
}

// Set the clock to a specific seconds value. Used by the clock editor and by
// the running clock's periodic persist.
//
// `period` is the period the client believed it was in. The write is scoped to
// it so a tick that was already in flight when the period changed can't land
// afterwards and clobber the fresh period's reset clock.
export async function setClock(input: {
  gameId: string;
  clockSeconds: number;
  period?: number;
}): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const res = await setClockCore(asScoring(supabase), input);
  if (!res.ok) return res;
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return { ok: true };
}

// Advance to the next period. 1→2→3→4(OT)→5(SO).
// At each transition we reset the clock: regulation periods → season period
// length, OT → 5:00, shootout → 0 (no clock).
export async function advancePeriod(input: { gameId: string }): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const res = await advancePeriodCore(asScoring(supabase), input);
  if (!res.ok) return res;
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return { ok: true };
}

// Record a goal. Increments the team's score atomically (read current, write back).
export async function recordGoal(input: {
  gameId: string;
  teamId: string;
  scorerId: string;
  assist1Id?: string | null;
  assist2Id?: string | null;
  period: number;
  clockSeconds: number;
}): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const res = await recordGoalCore(asScoring(supabase), input);
  if (!res.ok) return res;
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return res;
}

// Record a penalty + its resulting penalty shot. If the shot results in a
// goal, increment the SHOOTING team's score (which is the team OPPOSITE the
// committing team).
export async function recordPenalty(input: {
  gameId: string;
  committingTeamId: string;
  offenderId: string;
  penaltyType: PenaltyType;
  penaltyTypeOther?: string | null;
  shotTakerId: string;
  shotResult: "goal" | "saved";
  period: number;
  clockSeconds: number;
}): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const res = await recordPenaltyCore(asScoring(supabase), input);
  if (!res.ok) return res;
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return res;
}

// Adjust the shootout tally for one team. Used by the per-team +/− buttons
// during period 5. Does NOT touch home_score / away_score; the +1 for the
// winning team is applied at finalize time.
export async function adjustShootoutTally(input: {
  gameId: string;
  teamId: string;
  delta: 1 | -1;
}): Promise<ActionResult> {
  const guard = await ensureLiveAccess(input.gameId);
  if (!guard.ok) return guard;
  const { supabase, game } = guard;
  if (game.period !== 5) return { ok: false, error: "Not in shootout." };
  if (input.teamId !== game.home_team_id && input.teamId !== game.away_team_id) {
    return { ok: false, error: "Team is not in this game." };
  }
  const isHome = input.teamId === game.home_team_id;
  const cur = (isHome ? game.shootout_home_goals : game.shootout_away_goals) ?? 0;
  const next = Math.max(0, cur + input.delta);
  const update = isHome ? { shootout_home_goals: next } : { shootout_away_goals: next };
  const { error } = await supabase.from("games").update(update).eq("id", input.gameId);
  if (error) return dbFail(error);
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return { ok: true };
}

// Finalize a game. Determines decided_in from current period + score, applies
// any shootout +1 to the winning team, and flips status to 'final'. Refuses
// to finalize a tied regulation/OT game (must advance first) or a tied
// shootout. After finalize the game disappears from /score and lands on
// /standings + /stats + /games.
export async function finalizeGame(input: { gameId: string }): Promise<ActionResult> {
  const guard = await ensureLiveAccess(input.gameId);
  if (!guard.ok) return guard;
  const { supabase, game } = guard;

  let decidedIn: "regulation" | "ot" | "shootout";
  let homeScore = game.home_score;
  let awayScore = game.away_score;

  if (game.period <= 3) {
    if (game.home_score === game.away_score) {
      return { ok: false, error: "Game is tied. Advance to OT before finalizing." };
    }
    decidedIn = "regulation";
  } else if (game.period === 4) {
    if (game.home_score === game.away_score) {
      return { ok: false, error: "OT still tied. Go to shootout before finalizing." };
    }
    decidedIn = "ot";
  } else {
    const soHome = game.shootout_home_goals ?? 0;
    const soAway = game.shootout_away_goals ?? 0;
    if (soHome === soAway) {
      return { ok: false, error: "Shootout is tied. Adjust tallies before finalizing." };
    }
    decidedIn = "shootout";
    if (soHome > soAway) homeScore += 1;
    else awayScore += 1;
  }

  const { error } = await supabase
    .from("games")
    .update({
      status: "final",
      decided_in: decidedIn,
      home_score: homeScore,
      away_score: awayScore,
    })
    .eq("id", input.gameId);
  if (error) return dbFail(error);

  // Write the recap in the background so finalize stays instant. A failure
  // here is logged; the daily cron retries any final game missing a recap.
  // No revalidatePath needed: /games/[id] reads cookies, so it renders fresh
  // on every request.
  after(() => generateAndStore("recap", input.gameId));

  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  revalidatePath("/score");
  revalidatePath("/standings");
  revalidatePath("/stats");
  revalidatePath("/schedule");
  return { ok: true };
}

// Revert to the previous period. Only allowed when no events have been
// recorded in the current period — prevents orphaning stats.
export async function revertPeriod(input: { gameId: string }): Promise<ActionResult> {
  const guard = await ensureLiveAccess(input.gameId);
  if (!guard.ok) return guard;
  const { supabase, game } = guard;

  if (game.period <= 1) return { ok: false, error: "Already at period 1." };

  // Events already recorded in the period we're leaving keep the period they
  // were logged under — stepping back is for correcting a mis-tapped advance,
  // not for erasing play. The client warns when the period isn't empty.
  const { count } = await supabase
    .from("game_events")
    .select("id", { count: "exact", head: true })
    .eq("game_id", input.gameId)
    .eq("period", game.period);

  const prev = game.period - 1;
  const clock = await seedClockForPeriod(supabase, input.gameId, prev);

  const { error } = await supabase
    .from("games")
    .update({ period: prev, clock_seconds: clock })
    .eq("id", input.gameId);
  if (error) return dbFail(error);

  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  const left = count ?? 0;
  return {
    ok: true,
    message:
      left > 0
        ? `Back to ${formatPeriod(prev)} — ${left} event${left === 1 ? "" : "s"} stayed in ${formatPeriod(game.period)}.`
        : undefined,
  };
}

// Undo a specific event by id. Reverses any score increment it caused.
export async function undoEvent(input: {
  gameId: string;
  eventId: string;
}): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const supabase = await createSupabaseServerClient();
  const res = await undoEventCore(asScoring(supabase), input);
  if (!res.ok) return res;
  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return { ok: true };
}

export type EditPayload =
  | {
      type: "goal";
      scorerId: string;
      assist1Id: string | null;
      assist2Id: string | null;
      period: number;
      clockSeconds: number;
    }
  | {
      type: "penalty";
      offenderId: string;
      penaltyType: PenaltyType;
      penaltyTypeOther: string | null;
      shotTakerId: string;
      shotResult: "goal" | "saved";
      period: number;
      clockSeconds: number;
    };

// Edit an existing goal/penalty event in place (live only). Goal edits are
// stats-only. A penalty edit only changes the score when its shot result flips
// goal<->saved; the scoring (shooting) team is the side opposite the committing
// team (ev.team_id), which is never editable.
export async function editEvent(
  input: { gameId: string; eventId: string } & EditPayload,
): Promise<ActionResult> {
  const guard = await ensureLiveAccess(input.gameId);
  if (!guard.ok) return guard;
  const { supabase, game } = guard;

  const { data: ev, error: fetchErr } = await supabase
    .from("game_events")
    .select("id, type, team_id, penalty_shot_result")
    .eq("id", input.eventId)
    .eq("game_id", input.gameId)
    .single();
  if (fetchErr) return dbFail(fetchErr, "find that event");
  if (!ev) return { ok: false, error: "That event was already deleted." };
  if (ev.type !== input.type) {
    return { ok: false, error: "Event type can't be changed." };
  }

  // Clamp to the current period — an event can't belong to a period the game
  // hasn't reached (mirrors the client picker's 1..current bound).
  const period = Math.max(1, Math.min(game.period, Math.floor(input.period)));
  const clock = Math.max(0, Math.min(60 * 99, Math.floor(input.clockSeconds)));

  if (input.type === "goal") {
    if (!input.scorerId) return { ok: false, error: "Scorer required." };
    const { error: updErr } = await supabase
      .from("game_events")
      .update({
        period,
        clock_seconds: clock,
        player_id: input.scorerId,
        assist1_player_id: input.assist1Id ?? null,
        assist2_player_id: input.assist2Id ?? null,
      })
      .eq("id", input.eventId);
    if (updErr) return dbFail(updErr);
  } else {
    if (!input.offenderId) return { ok: false, error: "Offender required." };
    if (!PENALTY_TYPES.includes(input.penaltyType)) {
      return { ok: false, error: "Invalid penalty type." };
    }
    if (input.penaltyType === "other" && !input.penaltyTypeOther?.trim()) {
      return { ok: false, error: "Describe the penalty in the notes." };
    }
    if (!input.shotTakerId) return { ok: false, error: "Shot taker required." };

    const oldWasGoal = ev.penalty_shot_result === "goal";
    const newIsGoal = input.shotResult === "goal";

    const { error: updErr } = await supabase
      .from("game_events")
      .update({
        period,
        clock_seconds: clock,
        player_id: input.offenderId,
        penalty_type: input.penaltyType,
        penalty_type_other:
          input.penaltyType === "other" ? (input.penaltyTypeOther ?? "").trim() : null,
        penalty_shot_result: input.shotResult,
        penalty_shot_taker_id: input.shotTakerId,
      })
      .eq("id", input.eventId);
    if (updErr) return dbFail(updErr);

    if (oldWasGoal !== newIsGoal) {
      // Shooting team = opposite of committing team (ev.team_id).
      const shootingTeamIsHome = ev.team_id !== game.home_team_id;
      const cur = shootingTeamIsHome ? game.home_score : game.away_score;
      const next = Math.max(0, cur + (newIsGoal ? 1 : -1));
      const update = shootingTeamIsHome ? { home_score: next } : { away_score: next };
      const { error: scoreErr } = await supabase
        .from("games")
        .update(update)
        .eq("id", input.gameId);
      if (scoreErr) return dbFail(scoreErr);
    }
  }

  revalidatePath(`/score/${input.gameId}`);
  revalidatePath(`/games/${input.gameId}`);
  return { ok: true };
}

// Save voice-scorekeeper interactions for the game's admin-only voice log.
// Best effort: a failed log write never blocks scoring.
export async function logVoice(input: { gameId: string; entries: unknown[] }): Promise<ActionResult> {
  await requireRole(["admin", "scorekeeper"]);
  const rows = toVoiceLogRows(input.gameId, Array.isArray(input.entries) ? input.entries : []);
  if (rows.length === 0) return { ok: true };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("game_voice_log").insert(rows as Database["public"]["Tables"]["game_voice_log"]["Insert"][]);
  if (error) return dbFail(error);
  return { ok: true };
}
