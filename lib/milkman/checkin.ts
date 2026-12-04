// Pre-game check-in by voice, as pure functions over the check-in screen's
// unsaved state. The Milkman speaks a name; these match it against the two
// lists and return the next state for the screen to show, plus what to say.
// Nothing here writes: START GAME on the screen is still the only save.
import { POSITION_WORDS, IN_POSITION, titleCase, type LineupPosition } from "@/lib/voice/commands";
import { resolvePlayer, resolveTeam, spokenPlayer, type VoicePlayer, type VoiceTeam } from "@/lib/voice/resolve";
import type { RpcReply } from "./rpc";

export type CheckInPlayer = VoicePlayer & { isSub: boolean };
export type CheckInSide = { team: VoiceTeam; players: CheckInPlayer[] };
export type CheckInState = {
  home: CheckInSide;
  away: CheckInSide;
  checked: ReadonlySet<string>;
  /** League players who can be added as subs. */
  addable: { id: string; name: string }[];
};
/** `next` is null when nothing changed. */
export type CheckInResult = { next: CheckInState | null; reply: RpcReply };

type Side = "home" | "away";
const SIDES: Side[] = ["away", "home"];

const none = (reply: RpcReply): CheckInResult => ({ next: null, reply });
const ask = (text: string): CheckInResult => none({ ok: false, ask: text });
const error = (text: string) => none({ ok: false, error: text });

function pickSide(s: CheckInState, team: string | null): { ok: true; side: Side | null } | { ok: false; result: CheckInResult } {
  if (!team?.trim()) return { ok: true, side: null };
  const r = resolveTeam(team, s.home.team, s.away.team);
  if (r.kind === "match") return { ok: true, side: r.value.id === s.home.team.id ? "home" : "away" };
  return { ok: false, result: ask(`Which team, ${s.home.team.name} or ${s.away.team.name}?`) };
}

function withChecked(s: CheckInState, id: string, on: boolean): CheckInState {
  const checked = new Set(s.checked);
  if (on) checked.add(id);
  else checked.delete(id);
  return { ...s, checked };
}

export function setStatus(
  s: CheckInState,
  input: { team: string | null; player: string; status: "in" | "out" },
): CheckInResult {
  const picked = pickSide(s, input.team);
  if (!picked.ok) return picked.result;
  const sides = picked.side ? [picked.side] : SIDES;

  const hits: { side: Side; player: CheckInPlayer }[] = [];
  let ambiguous: CheckInPlayer[] = [];
  for (const side of sides) {
    const r = resolvePlayer(input.player, s[side].players);
    if (r.kind === "match") hits.push({ side, player: r.value as CheckInPlayer });
    if (r.kind === "ambiguous") ambiguous = ambiguous.concat(r.candidates as CheckInPlayer[]);
  }
  if (hits.length > 1) {
    const both = hits.map((h) => `${s[h.side].team.name} ${spokenPlayer(h.player)}`);
    return ask(`Which one: ${both.join(", or ")}?`);
  }
  // A match on one team plus close names on the other is still ambiguous: ask, never guess.
  if (ambiguous.length > 0) {
    const names = [...hits.map((h) => h.player), ...ambiguous].slice(0, 4).map(spokenPlayer);
    return ask(`Which one: ${names.join(", or ")}?`);
  }
  if (hits.length === 0) {
    const where = picked.side ? ` on ${s[picked.side].team.name}` : "";
    return error(`I couldn't find ${input.player}${where}.`);
  }
  return change(s, hits[0].side, hits[0].player, input.status, spokenPlayer(hits[0].player));
}

function change(s: CheckInState, side: Side, p: CheckInPlayer, status: "in" | "out", who: string): CheckInResult {
  const team = s[side].team.name;
  const on = status === "in";
  if (s.checked.has(p.id) === on) {
    return none({ ok: true, say: who === "You" ? `You're already ${status} for ${team}.` : `${who} is already ${status} for ${team}.` });
  }
  const say = who === "You" ? `You're ${status} for ${team}.` : `${who} ${status} for ${team}.`;
  return { next: withChecked(s, p.id, on), reply: { ok: true, say } };
}

/** "Mark me out" from the person talking, found by their linked player id. */
export function setOwnStatus(s: CheckInState, playerId: string | null, status: "in" | "out"): CheckInResult {
  if (!playerId) return error("You're not linked to a player, so I can't find you on the list.");
  for (const side of SIDES) {
    const p = s[side].players.find((x) => x.id === playerId);
    if (p) return change(s, side, p, status, "You");
  }
  return error("You're not on either team's list for this game.");
}

export function addSub(
  s: CheckInState,
  input: { team: string | null; player: string; position: string | null },
): CheckInResult {
  const picked = pickSide(s, input.team);
  if (!picked.ok) return picked.result;
  if (!picked.side) return ask(`Which team is the sub for, ${s.home.team.name} or ${s.away.team.name}?`);
  const side = picked.side;

  for (const other of SIDES) {
    const r = resolvePlayer(input.player, s[other].players);
    if (r.kind === "match") return error(`${spokenPlayer(r.value)} is already on the list for ${s[other].team.name}.`);
  }

  const pool: VoicePlayer[] = s.addable.map((p) => ({ ...p, number: null, position: "forward" }));
  const r = resolvePlayer(input.player, pool);
  if (r.kind === "ambiguous") {
    return ask(`Which sub: ${r.candidates.slice(0, 4).map((p) => p.name).join(", or ")}?`);
  }
  if (r.kind === "none") return error(`${titleCase(input.player)} isn't in the league yet. Add them on screen with New sub.`);

  const position: LineupPosition | undefined = POSITION_WORDS[input.position?.trim().toLowerCase() ?? ""];
  if (!position) return ask(`Is ${r.value.name} playing forward, defense, or goalie?`);

  const player: CheckInPlayer = { id: r.value.id, name: r.value.name, number: null, position, isSub: true };
  const next = withChecked({ ...s, [side]: { ...s[side], players: [...s[side].players, player] } }, player.id, true);
  return { next, reply: { ok: true, say: `${player.name} in for ${s[side].team.name} ${IN_POSITION[position]}.` } };
}

/** The "that's everyone" read-back: counts, goalies, rostered players not ticked. */
export function summary(s: CheckInState): string {
  const parts: string[] = [];
  for (const side of SIDES) {
    const { team, players } = s[side];
    const inNow = players.filter((p) => s.checked.has(p.id));
    const goalies = inNow.filter((p) => p.position === "goalie").length;
    parts.push(
      goalies === 0
        ? `${team.name} has ${inNow.length} in. ${team.name} has no goalie checked in.`
        : `${team.name} has ${inNow.length} in, ${goalies} goalie${goalies === 1 ? "" : "s"}.`,
    );
    const missing = players.filter((p) => !p.isSub && !s.checked.has(p.id));
    if (missing.length > 0) parts.push(`Not checked in for ${team.name}: ${missing.map(spokenPlayer).join(", ")}.`);
  }
  parts.push("Tap Start game when you're ready.");
  return parts.join(" ");
}
