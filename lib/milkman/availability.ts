// The game a mark-me-in/out request acts on: the player's next game, exactly the one
// the Account page shows as "Your next game" (the one the IN/OUT toggle acts on): the
// team's earliest still-scheduled game at or after now. Later games are changed in the
// app, not by voice. Games that have started are locked by the existing availability
// rules and never appear in this list.
import { speakWhen } from "./speak";

export type UpcomingGame = {
  id: string;
  scheduled_at: string;
  opponent: string | null;
  location: string | null;
  /** The player's current answer for this game, if any. */
  mine: "in" | "out" | null;
};

/** Result of the server action that lists the viewer's upcoming games. */
export type MyGames =
  | { ok: true; games: UpcomingGame[]; live: { opponent: string | null } | null }
  | { ok: false; error: string };

export function describeGame(g: UpcomingGame, now: Date): string {
  const when = speakWhen(g.scheduled_at, now);
  return g.opponent ? `${when} against ${g.opponent}` : when;
}

/** The earliest upcoming game, or null when there is none. */
export function nextGame(games: UpcomingGame[]): UpcomingGame | null {
  return [...games].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0] ?? null;
}
