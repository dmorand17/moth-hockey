// Pure checks shared by the live-scoring writers (lib/scoring/live.ts), so the
// scorekeeper buttons, the voice agent, and the MCP server all enforce the
// same rules. No DB access here: unit tested in validate.test.ts.

import { PENALTY_TYPES, type PenaltyType } from "@/app/score/[gameId]/penalty-types";

export type LiveGameTeams = { home_team_id: string; away_team_id: string };

export type GoalFields = {
  teamId: string;
  scorerId: string;
  assist1Id?: string | null;
  assist2Id?: string | null;
  period: number;
  clockSeconds: number;
};

export type PenaltyFields = {
  committingTeamId: string;
  offenderId: string;
  penaltyType: PenaltyType;
  penaltyTypeOther?: string | null;
  shotTakerId: string;
  shotResult: "goal" | "saved";
  period: number;
  clockSeconds: number;
};

const inGame = (g: LiveGameTeams, teamId: string) => teamId === g.home_team_id || teamId === g.away_team_id;

function checkStamp(period: number, clockSeconds: number): string | null {
  if (!Number.isInteger(period) || period < 1 || period > 5) return "Invalid period.";
  if (!Number.isFinite(clockSeconds) || clockSeconds < 0 || clockSeconds > 99 * 60) return "Invalid clock.";
  return null;
}

export function validateGoal(g: LiveGameTeams, f: GoalFields): string | null {
  if (!inGame(g, f.teamId)) return "Team is not in this game.";
  if (!f.scorerId) return "Scorer required.";
  const ids = [f.scorerId, f.assist1Id, f.assist2Id].filter(Boolean);
  if (new Set(ids).size !== ids.length) return "A player can't assist their own goal or assist twice.";
  return checkStamp(f.period, f.clockSeconds);
}

export function validatePenalty(g: LiveGameTeams, f: PenaltyFields): string | null {
  if (!inGame(g, f.committingTeamId)) return "Team is not in this game.";
  if (!PENALTY_TYPES.includes(f.penaltyType)) return "Invalid penalty type.";
  if (f.penaltyType === "other" && !f.penaltyTypeOther?.trim()) return "Describe the penalty in the notes.";
  if (!f.offenderId) return "Offender required.";
  if (!f.shotTakerId) return "Penalty shot taker required.";
  if (f.shotResult !== "goal" && f.shotResult !== "saved") return "Invalid penalty shot result.";
  return checkStamp(f.period, f.clockSeconds);
}

/** Clamp a clock value the way setClock always has: 0..99:00, whole seconds. */
export const clampClock = (s: number) => Math.max(0, Math.min(60 * 99, Math.floor(s)));

/** Seconds a period starts with: regulation = season length, OT = 5:00, shootout = no clock. */
export function periodStartClock(period: number, periodLengthMinutes: number | null | undefined): number {
  if (period === 4) return 5 * 60;
  if (period >= 5) return 0;
  return (periodLengthMinutes ?? 17) * 60;
}
