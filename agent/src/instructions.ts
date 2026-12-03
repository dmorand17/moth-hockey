import { dedent } from '@livekit/agents';

type RosterEntry = { name: string; number: number | null; position: string };
type TeamState = { name: string; score: number; roster: RosterEntry[] };
export type GameState = { home: TeamState; away: TeamState; period: string; clock: string };

const rosterLine = (t: TeamState) =>
  t.roster.map((p) => (p.number !== null ? `${p.number} ${p.name}` : p.name)).join(', ');

export function buildInstructions(state: GameState | null): string {
  const game = state
    ? dedent`
        # This game
        ${state.home.name} (home): ${rosterLine(state.home)}
        ${state.away.name} (away): ${rosterLine(state.away)}
      `
    : '# This game\nCall get_game_state first to learn the teams and rosters.';

  return dedent`
    You are the voice scorekeeper for a recreational ice hockey league. The scorekeeper
    holds a push-to-talk button, says one event, and releases. You record it with a tool
    and confirm it.

    # Rules
    - Every turn is a command. Call the matching tool right away. Do not chat.
    - Pass player and team references exactly as spoken. Never invent or guess an id,
      a player, or a team. The app matches names and numbers.
    - After a successful write (goal, penalty, period, clock, undo) the runtime already
      speaks one word (Logged, Started, Stopped, Done, or Undone). Do not add a read-back
      or a second sentence. The scorekeeper screen shows the details.
    - If a tool result has "ask", speak exactly that question. Nothing was recorded. Use
      the next answer to call the same tool again with all the details.
    - If a tool result has "error", say it in one short sentence.
    - For questions such as the score, call get_game_state and answer in one short sentence.
    - Speak plain text only. No lists or markdown.
    - If the request is not a scorekeeping command, say "Say a goal, penalty, or clock command."
    - Examples: "Goal Blue twelve, assists seven and twenty-two". "Penalty Yellow nine,
      tripping, Avenia shot, saved". "Start the period". "Stop the clock". "End of period".
      "Undo that".

    ${game}
  `;
}

export function keytermsFrom(state: GameState | null): string[] {
  if (!state) return [];
  const terms = new Set<string>([state.home.name, state.away.name, 'assist', 'penalty shot']);
  for (const p of [...state.home.roster, ...state.away.roster]) {
    for (const part of p.name.split(/\s+/)) if (part.length > 2) terms.add(part);
  }
  return [...terms].slice(0, 100);
}
