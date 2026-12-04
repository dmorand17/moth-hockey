// Picks which game a mark-me-in/out request means, in code, from the player's
// own upcoming games. "Current" is exactly the game the Account page shows as
// "Your next game" (the one the IN/OUT toggle acts on): the team's earliest
// still-scheduled game at or after now. "Future" is any later scheduled game.
// Games that have started are locked by the existing availability rules and
// never appear in this list.
import { leagueDateKey, leagueWeekday } from "@/lib/timezone";
import { joinList, speakWhen } from "./speak";
import { normalize, resolveName } from "./resolve";
import type { MarkAvailabilityInput } from "./rpc";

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

export type GamePick =
  | { kind: "game"; game: UpcomingGame }
  | { kind: "ask"; question: string }
  | { kind: "none"; message: string };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const OPPONENT_FILLER = new Set(["game", "games", "match", "against", "versus", "vs", "v", "the", "one", "with", "on", "for", "my"]);
const ORDINALS: Record<string, number> = { first: 0, second: 1, third: 2, fourth: 3, next: 0, following: 0, after: 1 };

export function describeGame(g: UpcomingGame, now: Date): string {
  const when = speakWhen(g.scheduled_at, now);
  return g.opponent ? `${when} against ${g.opponent}` : when;
}

const dayNumber = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};
// Sunday-based week index in the league timezone.
const weekIndex = (iso: string) => Math.floor((dayNumber(leagueDateKey(iso)) - leagueWeekday(iso)) / 7);

function byWhen(games: UpcomingGame[], whenRaw: string, now: Date): UpcomingGame[] | null {
  const when = normalize(whenRaw);
  if (!when) return null;
  const words = when.split(" ");

  const nowWeek = weekIndex(now.toISOString());
  if (/\bnext week\b/.test(when)) return games.filter((g) => weekIndex(g.scheduled_at) === nowWeek + 1);
  if (/\bthis week\b/.test(when)) return games.filter((g) => weekIndex(g.scheduled_at) === nowWeek);

  // "December 17", "dec 17", "the 17th".
  const month = MONTHS.findIndex((m) => words.some((w) => w === m || w === m.slice(0, 3) || (m === "september" && w === "sept")));
  const dayMatch = when.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (dayMatch) {
    const day = Number(dayMatch[1]);
    const hits = games.filter((g) => {
      const [, m, d] = leagueDateKey(g.scheduled_at).split("-").map(Number);
      return d === day && (month < 0 || m - 1 === month);
    });
    if (hits.length > 0) return hits;
  }

  const weekday = WEEKDAYS.findIndex((d) => words.includes(d));
  if (weekday >= 0) return games.filter((g) => leagueWeekday(g.scheduled_at) === weekday);

  const ordinal = words.find((w) => w in ORDINALS);
  if (ordinal !== undefined && words.length <= 3) {
    const g = games[ORDINALS[ordinal]];
    return g ? [g] : [];
  }

  // Otherwise treat it as an opponent name ("the Giants", "against blue").
  const named = games.filter((g) => g.opponent).map((g) => ({ id: g.id, names: [g.opponent!] }));
  const hint = words.filter((w) => !OPPONENT_FILLER.has(w)).join(" ");
  const r = hint ? resolveName(hint, named) : ({ status: "none" } as const);
  if (r.status === "match") return games.filter((g) => g.id === r.item.id);
  if (r.status === "ambiguous") return games.filter((g) => r.items.some((i) => i.id === g.id));
  return [];
}

export function pickAvailabilityGame(
  all: UpcomingGame[],
  input: Pick<MarkAvailabilityInput, "game" | "when">,
  now: Date = new Date(),
): GamePick {
  const games = [...all].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  if (games.length === 0) return { kind: "none", message: "You don't have any upcoming games." };

  if (input.game === "current") return { kind: "game", game: games[0] };

  const future = games.slice(1);
  if (future.length === 0) return { kind: "none", message: "You don't have any games after your next one." };

  const options = (list: UpcomingGame[]) => joinList(list.slice(0, 4).map((g) => describeGame(g, now)));
  if (!input.when) {
    if (future.length === 1) return { kind: "game", game: future[0] };
    return { kind: "ask", question: `Which game: ${options(future)}?` };
  }
  const hits = byWhen(future, input.when, now) ?? [];
  if (hits.length === 1) return { kind: "game", game: hits[0] };
  if (hits.length > 1) return { kind: "ask", question: `Which one: ${options(hits)}?` };
  return { kind: "ask", question: `I couldn't match that to one of your games. Which: ${options(future)}?` };
}
