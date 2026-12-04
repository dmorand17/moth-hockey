// Maps voice tool calls onto the existing scorekeeper server actions. Pure: the
// actions and clock controls are injected, so the mapping is unit tested
// without a browser, LiveKit, or Supabase. The tab (components/VoiceControl)
// supplies the real implementations.

import type { ActionResult } from "@/lib/action-result";
import type { PenaltyType } from "@/app/score/[gameId]/penalty-types";
import { formatClock } from "@/lib/format";
import {
  resolvePenaltyType,
  resolvePlayer,
  resolveTeam,
  spokenPlayer,
  type VoicePlayer,
  type VoiceTeam,
} from "./resolve";
import type { GoalArgs, PenaltyArgs, ToolResult, VoiceToolName } from "./protocol";

export type VoiceEvent = {
  id: string;
  type: "goal" | "penalty";
  team_id: string;
  period: number;
  clock_seconds: number;
  scorer_name: string | null;
  penalty_type: string | null;
  penalty_shot_result: "goal" | "saved" | null;
};

export type VoiceContext = {
  gameId: string;
  home: VoiceTeam;
  away: VoiceTeam;
  homeRoster: VoicePlayer[];
  awayRoster: VoicePlayer[];
  homeScore: number;
  awayScore: number;
  period: number;
  /** Clock to stamp events with: the clock when the talk button was pressed. */
  clockSeconds: number;
  running: boolean;
  /** Newest first, as the scorekeeper's events list shows them. */
  events: VoiceEvent[];
  /** Everyone in the league, to find a sub by name. */
  leaguePlayers?: { id: string; name: string }[];
  /** Season-roster players not in this game's lineup, for "mark back in". */
  homeBench?: VoicePlayer[];
  awayBench?: VoicePlayer[];
};

export type LineupPosition = "forward" | "defense" | "goalie";

export type RecordGoalInput = {
  gameId: string;
  teamId: string;
  scorerId: string;
  assist1Id: string | null;
  assist2Id: string | null;
  period: number;
  clockSeconds: number;
};

export type RecordPenaltyInput = {
  gameId: string;
  committingTeamId: string;
  offenderId: string;
  penaltyType: PenaltyType;
  penaltyTypeOther: string | null;
  shotTakerId: string;
  shotResult: "goal" | "saved";
  period: number;
  clockSeconds: number;
};

export type VoiceDeps = {
  recordGoal: (input: RecordGoalInput) => Promise<ActionResult>;
  recordPenalty: (input: RecordPenaltyInput) => Promise<ActionResult>;
  advancePeriod: (input: { gameId: string }) => Promise<ActionResult>;
  undoEvent: (input: { gameId: string; eventId: string }) => Promise<ActionResult>;
  setRunning: (running: boolean) => void;
  /** Sets the scorekeeper's clock without changing whether it runs. */
  applyClock: (clockSeconds: number) => void;
  addToLineup: (input: { gameId: string; teamId: string; playerId: string; position: LineupPosition }) => Promise<ActionResult>;
  removeFromLineup: (input: { gameId: string; playerId: string }) => Promise<ActionResult>;
  createPlayer: (input: {
    firstName: string;
    lastName: string;
    position: LineupPosition;
  }) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  /** Opens the lineup sheet on the scorekeeper's screen. */
  showLineup: () => void;
};

const PERIOD_WORDS = ["", "first period", "second period", "third period", "overtime", "shootout"];
export const spokenPeriod = (p: number) => PERIOD_WORDS[p] ?? `period ${p}`;

const teamOf = (ctx: VoiceContext, teamId: string) => (teamId === ctx.home.id ? ctx.home : ctx.away);
const otherTeam = (ctx: VoiceContext, teamId: string) => (teamId === ctx.home.id ? ctx.away : ctx.home);
const rosterOf = (ctx: VoiceContext, teamId: string) =>
  teamId === ctx.home.id ? ctx.homeRoster : ctx.awayRoster;

const names = (ps: VoicePlayer[]) => ps.map(spokenPlayer);

function score(ctx: VoiceContext, homeDelta: number, awayDelta: number): string {
  return `${ctx.home.name} ${ctx.homeScore + homeDelta}, ${ctx.away.name} ${ctx.awayScore + awayDelta}`;
}

type Picked<T> = { ok: true; value: T } | { ok: false; result: ToolResult };

function pickTeam(ctx: VoiceContext, ref: string | null | undefined): Picked<VoiceTeam | null> {
  if (!ref || !ref.trim()) return { ok: true, value: null };
  const r = resolveTeam(ref, ctx.home, ctx.away);
  if (r.kind === "match") return { ok: true, value: r.value };
  return {
    ok: false,
    result: { ok: false, ask: `Which team, ${ctx.home.name} or ${ctx.away.name}?`, candidates: [ctx.home.name, ctx.away.name] },
  };
}

// Find a player. With a team, search that roster; without one, search both and
// infer the team when the match is unique.
function pickPlayer(
  ctx: VoiceContext,
  ref: string,
  team: VoiceTeam | null,
  role: string,
): Picked<{ player: VoicePlayer; team: VoiceTeam }> {
  const pools: { team: VoiceTeam; roster: VoicePlayer[] }[] = team
    ? [{ team, roster: rosterOf(ctx, team.id) }]
    : [
        { team: ctx.home, roster: ctx.homeRoster },
        { team: ctx.away, roster: ctx.awayRoster },
      ];
  const hits: { player: VoicePlayer; team: VoiceTeam }[] = [];
  let ambiguous: VoicePlayer[] = [];
  for (const pool of pools) {
    const r = resolvePlayer(ref, pool.roster);
    if (r.kind === "match") hits.push({ player: r.value, team: pool.team });
    if (r.kind === "ambiguous") ambiguous = ambiguous.concat(r.candidates);
  }
  if (hits.length === 1 && ambiguous.length === 0) return { ok: true, value: hits[0] };
  if (hits.length > 1) {
    return {
      ok: false,
      result: {
        ok: false,
        ask: `Which team is the ${role} on, ${ctx.home.name} or ${ctx.away.name}?`,
        candidates: hits.map((h) => `${h.team.name} ${spokenPlayer(h.player)}`),
      },
    };
  }
  const candidates = [...hits.map((h) => h.player), ...ambiguous].slice(0, 4);
  if (candidates.length > 0) {
    return {
      ok: false,
      result: { ok: false, ask: `Which ${role}: ${names(candidates).join(", or ")}?`, candidates: names(candidates) },
    };
  }
  const where = team ? ` on ${team.name}` : "";
  return { ok: false, result: { ok: false, ask: `I couldn't find ${ref}${where}. Who was the ${role}?` } };
}

function stamp(ctx: VoiceContext): string {
  return `${formatClock(ctx.clockSeconds)} ${spokenPeriod(ctx.period)}`;
}

export function planGoal(
  ctx: VoiceContext,
  args: GoalArgs,
): { ok: true; input: RecordGoalInput; say: string } | { ok: false; result: ToolResult } {
  if (ctx.period >= 5) return { ok: false, result: { ok: false, error: "Shootout goals are tallied on screen, not by voice yet." } };
  const t = pickTeam(ctx, args.team);
  if (!t.ok) return t;
  // "Goal Frost Giants" with no scorer: ask, instead of searching for nothing.
  if (!spoken(args.scorer)) {
    return { ok: false, result: { ok: false, ask: t.value ? `Who scored for ${t.value.name}?` : "Who scored?" } };
  }
  const s = pickPlayer(ctx, args.scorer, t.value, "scorer");
  if (!s.ok) return s;
  const team = s.value.team;
  const scorer = s.value.player;

  const assistRefs = (args.assists ?? []).filter(spoken);
  if (assistRefs.length > 2) {
    return { ok: false, result: { ok: false, ask: "A goal has at most two assists. Which two?" } };
  }
  const assists: VoicePlayer[] = [];
  for (const ref of assistRefs) {
    const a = pickPlayer(ctx, ref, team, "assist");
    if (!a.ok) return a;
    if (a.value.player.id === scorer.id || assists.some((x) => x.id === a.value.player.id)) {
      return { ok: false, result: { ok: false, ask: `${spokenPlayer(a.value.player)} is already on this goal. Who had the assist?` } };
    }
    assists.push(a.value.player);
  }

  const isHome = team.id === ctx.home.id;
  const assistText = assists.length ? `, from ${names(assists).join(" and ")}` : ", unassisted";
  return {
    ok: true,
    input: {
      gameId: ctx.gameId,
      teamId: team.id,
      scorerId: scorer.id,
      assist1Id: assists[0]?.id ?? null,
      assist2Id: assists[1]?.id ?? null,
      period: ctx.period,
      clockSeconds: ctx.clockSeconds,
    },
    say: `${team.name} goal, ${spokenPlayer(scorer)}${assistText}. ${score(ctx, isHome ? 1 : 0, isHome ? 0 : 1)}.`,
  };
}

// Words that fill the penalty slot without naming an infraction. Saving them
// as an "other" penalty put "unknown" in the game log, so ask instead.
const VAGUE_PENALTY =
  /^(unknown|not sure|i'?m not sure|don'?t know|i don'?t know|no idea|idk|n\/?a|none|nothing|something|penalty|a penalty|other|\?+)[.!?]*$/i;

export function planPenalty(
  ctx: VoiceContext,
  args: PenaltyArgs,
): { ok: true; input: RecordPenaltyInput; say: string } | { ok: false; result: ToolResult } {
  const t = pickTeam(ctx, args.team);
  if (!t.ok) return t;
  if (!spoken(args.offender)) {
    return { ok: false, result: { ok: false, ask: t.value ? `Who took the penalty for ${t.value.name}?` : "Who took the penalty?" } };
  }
  const o = pickPlayer(ctx, args.offender, t.value, "player who took the penalty");
  if (!o.ok) return o;
  const committing = o.value.team;
  const offender = o.value.player;
  const shooting = otherTeam(ctx, committing.id);

  if (!args.penalty || !args.penalty.trim() || VAGUE_PENALTY.test(args.penalty.trim())) {
    return { ok: false, result: { ok: false, ask: `What was the penalty on ${spokenPlayer(offender)}?` } };
  }
  const pen = resolvePenaltyType(args.penalty);

  if (!args.shot_taker || !args.shot_taker.trim()) {
    return { ok: false, result: { ok: false, ask: `Who took the penalty shot for ${shooting.name}?` } };
  }
  const st = pickPlayer(ctx, args.shot_taker, shooting, "shooter");
  if (!st.ok) return st;
  if (args.shot_result !== "goal" && args.shot_result !== "saved") {
    return { ok: false, result: { ok: false, ask: "Did the penalty shot score, or was it saved?" } };
  }

  const shooterIsHome = shooting.id === ctx.home.id;
  const scored = args.shot_result === "goal";
  const penText = pen.type === "other" ? (pen.other ?? "penalty") : pen.type.replace(/_/g, " ");
  const shotText = scored
    ? `Penalty shot scored by ${spokenPlayer(st.value.player)}. ${score(ctx, shooterIsHome ? 1 : 0, shooterIsHome ? 0 : 1)}.`
    : `Shot by ${spokenPlayer(st.value.player)}, saved.`;
  return {
    ok: true,
    input: {
      gameId: ctx.gameId,
      committingTeamId: committing.id,
      offenderId: offender.id,
      penaltyType: pen.type,
      penaltyTypeOther: pen.other,
      shotTakerId: st.value.player.id,
      shotResult: args.shot_result,
      period: ctx.period,
      clockSeconds: ctx.clockSeconds,
    },
    say: `${committing.name} penalty, ${spokenPlayer(offender)}, ${penText}. ${shotText}`,
  };
}

export function gameState(ctx: VoiceContext) {
  const roster = (ps: VoicePlayer[]) =>
    ps.map((p) => ({ name: p.name, number: p.number, position: p.position }));
  return {
    home: { name: ctx.home.name, score: ctx.homeScore, roster: roster(ctx.homeRoster) },
    away: { name: ctx.away.name, score: ctx.awayScore, roster: roster(ctx.awayRoster) },
    period: spokenPeriod(ctx.period),
    clock: formatClock(ctx.clockSeconds),
    clockRunning: ctx.running,
    recentEvents: ctx.events.slice(0, 5).map((e) => ({
      type: e.type,
      team: teamOf(ctx, e.team_id).name,
      player: e.scorer_name,
      penalty: e.penalty_type,
      period: spokenPeriod(e.period),
      clock: formatClock(e.clock_seconds),
    })),
  };
}

const fail = (res: ActionResult): ToolResult => ({ ok: false, error: res.ok ? "Unknown error" : res.error });

function describeEvent(ctx: VoiceContext, e: VoiceEvent): string {
  const team = teamOf(ctx, e.team_id).name;
  const who = e.scorer_name ? ` by ${e.scorer_name}` : "";
  return e.type === "goal" ? `${team} goal${who}` : `${team} penalty${who}`;
}

// Run one tool call. `args` comes from the LLM, so treat it as untrusted:
// every field is re-validated here and again by the server action.
export async function runVoiceTool(
  name: VoiceToolName,
  args: Record<string, unknown>,
  ctx: VoiceContext,
  deps: VoiceDeps,
): Promise<ToolResult> {
  switch (name) {
    case "get_game_state":
      return { ok: true, say: "", data: gameState(ctx) };

    case "record_goal": {
      const plan = planGoal(ctx, {
        team: str(args.team),
        scorer: str(args.scorer) ?? "",
        assists: Array.isArray(args.assists) ? args.assists.map(String) : null,
      });
      if (!plan.ok) return plan.result;
      // Assists not mentioned yet (null, not an empty list): ask before writing.
      if (!Array.isArray(args.assists)) return { ok: false, ask: "Any assists?" };
      const res = await deps.recordGoal(plan.input);
      return res.ok ? { ok: true, say: plan.say } : fail(res);
    }

    case "record_penalty": {
      const result = str(args.shot_result);
      const plan = planPenalty(ctx, {
        team: str(args.team),
        offender: str(args.offender) ?? "",
        penalty: str(args.penalty) ?? "",
        shot_taker: str(args.shot_taker),
        shot_result: result === "goal" || result === "saved" ? result : null,
      });
      if (!plan.ok) return plan.result;
      const res = await deps.recordPenalty(plan.input);
      return res.ok ? { ok: true, say: plan.say } : fail(res);
    }

    case "start_period":
    case "resume_clock": {
      if (ctx.period >= 5) return { ok: false, error: "There's no clock in a shootout." };
      if (ctx.running) return { ok: true, say: "Clock's already running." };
      if (ctx.clockSeconds <= 0) return { ok: false, error: "The clock is at zero. Advance the period first." };
      deps.setRunning(true);
      return {
        ok: true,
        say: name === "start_period" ? `${capital(spokenPeriod(ctx.period))} started.` : `Clock running, ${formatClock(ctx.clockSeconds)}.`,
      };
    }

    case "pause_clock":
      if (!ctx.running) return { ok: true, say: "Clock's already stopped." };
      deps.setRunning(false);
      return { ok: true, say: `Clock stopped, ${stamp(ctx)}.` };

    case "set_clock": {
      if (ctx.period >= 5) return { ok: false, error: "There's no clock in a shootout." };
      const m = /^(\d{1,2}):([0-5]\d)$/.exec(str(args.clock)?.trim() ?? "");
      if (!m) return { ok: false, error: "Say the clock as minutes and seconds, like ten oh two." };
      const seconds = Number(m[1]) * 60 + Number(m[2]);
      deps.applyClock(seconds);
      return { ok: true, say: `Clock set to ${formatClock(seconds)}.` };
    }

    case "advance_period": {
      if (ctx.period >= 5) return { ok: false, error: "Already in the shootout." };
      if (ctx.period >= 3 && ctx.homeScore !== ctx.awayScore) {
        return { ok: false, error: "The game isn't tied. Finalize it on screen instead of advancing." };
      }
      deps.setRunning(false);
      const res = await deps.advancePeriod({ gameId: ctx.gameId });
      return res.ok ? { ok: true, say: `End of ${spokenPeriod(ctx.period)}. Ready for ${spokenPeriod(ctx.period + 1)}.` } : fail(res);
    }

    case "undo_last_event": {
      const last = ctx.events[0];
      if (!last) return { ok: false, error: "There are no events to undo." };
      const res = await deps.undoEvent({ gameId: ctx.gameId, eventId: last.id });
      return res.ok ? { ok: true, say: `Removed ${describeEvent(ctx, last)}.` } : fail(res);
    }

    case "mark_out": {
      deps.showLineup();
      const t = pickTeam(ctx, str(args.team));
      if (!t.ok) return t.result;
      const ref = str(args.player);
      if (!spoken(ref)) return { ok: false, ask: t.value ? `Who's out for ${t.value.name}?` : "Who's out?" };
      const p = pickPlayer(ctx, ref, t.value, "player");
      if (!p.ok) return p.result;
      const res = await deps.removeFromLineup({ gameId: ctx.gameId, playerId: p.value.player.id });
      return res.ok ? { ok: true, say: `${spokenPlayer(p.value.player)} out for ${p.value.team.name}.` } : fail(res);
    }

    case "add_sub":
      deps.showLineup();
      return addSub(ctx, args, deps);

    case "mark_in":
      deps.showLineup();
      return markIn(ctx, args, deps);

    case "show_lineup":
      deps.showLineup();
      return { ok: true, say: "Here's the lineup." };
  }
}

// Put a rostered player who isn't in the lineup back in, at their roster position.
async function markIn(ctx: VoiceContext, args: Record<string, unknown>, deps: VoiceDeps): Promise<ToolResult> {
  const t = pickTeam(ctx, str(args.team));
  if (!t.ok) return t.result;
  const ref = str(args.player);
  if (!spoken(ref)) return { ok: false, ask: "Who's back in?" };

  const sides = [
    { team: ctx.home, lineup: ctx.homeRoster, bench: ctx.homeBench ?? [] },
    { team: ctx.away, lineup: ctx.awayRoster, bench: ctx.awayBench ?? [] },
  ].filter((s) => !t.value || s.team.id === t.value.id);

  for (const side of sides) {
    const r = resolvePlayer(ref, side.lineup);
    if (r.kind === "match") return { ok: false, error: `${spokenPlayer(r.value)} is already in for ${side.team.name}.` };
  }

  const hits: { player: VoicePlayer; team: VoiceTeam }[] = [];
  let ambiguous: VoicePlayer[] = [];
  for (const side of sides) {
    const r = resolvePlayer(ref, side.bench);
    if (r.kind === "match") hits.push({ player: r.value, team: side.team });
    if (r.kind === "ambiguous") ambiguous = ambiguous.concat(r.candidates);
  }
  if (hits.length === 1 && ambiguous.length === 0) {
    const { player, team } = hits[0];
    const res = await deps.addToLineup({ gameId: ctx.gameId, teamId: team.id, playerId: player.id, position: player.position });
    return res.ok ? { ok: true, say: `${spokenPlayer(player)} back in for ${team.name}.` } : fail(res);
  }
  if (hits.length > 1) {
    return {
      ok: false,
      ask: `Which team, ${ctx.home.name} or ${ctx.away.name}?`,
      candidates: hits.map((h) => `${h.team.name} ${spokenPlayer(h.player)}`),
    };
  }
  const candidates = [...hits.map((h) => h.player), ...ambiguous].slice(0, 4);
  if (candidates.length > 0) {
    return { ok: false, ask: `Who's back in: ${names(candidates).join(", or ")}?`, candidates: names(candidates) };
  }
  const where = t.value ? `${t.value.name}'s` : "either";
  return { ok: false, ask: `${titleCase(ref)} isn't on ${where} roster. Add them as a sub?` };
}

export const POSITION_WORDS: Record<string, LineupPosition> = {
  forward: "forward",
  defense: "defense",
  defence: "defense",
  d: "defense",
  goalie: "goalie",
  goal: "goalie",
  goaltender: "goalie",
};
export const IN_POSITION: Record<LineupPosition, string> = { forward: "at forward", defense: "on defense", goalie: "in goal" };

export const titleCase = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");

// Add a sub: someone already in the league, or (after a yes) a brand-new player.
// Asks for the team, the name, and the position before writing anything.
async function addSub(ctx: VoiceContext, args: Record<string, unknown>, deps: VoiceDeps): Promise<ToolResult> {
  const t = pickTeam(ctx, str(args.team));
  if (!t.ok) return t.result;
  const team = t.value;
  if (!team) return { ok: false, ask: `Which team is the sub for, ${ctx.home.name} or ${ctx.away.name}?` };
  const ref = str(args.player);
  if (!spoken(ref)) return { ok: false, ask: "Who's the sub?" };

  for (const [side, roster] of [
    [ctx.home, ctx.homeRoster],
    [ctx.away, ctx.awayRoster],
  ] as const) {
    const r = resolvePlayer(ref, roster);
    if (r.kind === "match") return { ok: false, error: `${spokenPlayer(r.value)} is already in the lineup for ${side.name}.` };
  }

  const inLineup = new Set([...ctx.homeRoster, ...ctx.awayRoster].map((p) => p.id));
  const pool: VoicePlayer[] = (ctx.leaguePlayers ?? [])
    .filter((p) => !inLineup.has(p.id))
    .map((p) => ({ ...p, number: null, position: "forward" }));
  const r = resolvePlayer(ref, pool);
  if (r.kind === "ambiguous") {
    const candidates = r.candidates.slice(0, 4).map((p) => p.name);
    return { ok: false, ask: `Which sub: ${candidates.join(", or ")}?`, candidates };
  }
  const existing = r.kind === "match" ? r.value : null;
  const name = existing ? existing.name : titleCase(ref);
  const words = name.split(" ");
  if (!existing && words.length < 2) return { ok: false, ask: "What's the sub's first and last name?" };

  const position = POSITION_WORDS[str(args.position)?.trim().toLowerCase() ?? ""];
  if (!position) return { ok: false, ask: `Is ${name} playing forward, defense, or goalie?` };

  let playerId = existing?.id;
  if (!playerId) {
    if (args.new_player !== true) {
      return {
        ok: false,
        ask: `${name} isn't in the league yet. Add them to ${team.name} as a new player, ${IN_POSITION[position]}?`,
      };
    }
    const created = await deps.createPlayer({ firstName: words[0], lastName: words.slice(1).join(" "), position });
    if (!created.ok) return { ok: false, error: created.error };
    playerId = created.id;
  }
  const res = await deps.addToLineup({ gameId: ctx.gameId, teamId: team.id, playerId, position });
  return res.ok ? { ok: true, say: `${name} in for ${team.name} ${IN_POSITION[position]}.` } : fail(res);
}

// The LLM sometimes writes the word "null" or "none" for a detail nobody said.
function spoken(v: string | null | undefined): v is string {
  const t = v?.trim().toLowerCase();
  return !!t && t !== "null" && t !== "none" && t !== "unknown";
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
