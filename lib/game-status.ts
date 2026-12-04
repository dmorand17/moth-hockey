// One definition of "next game" for every screen (pure; no DB access).

type Status = "scheduled" | "live" | "final";
type Timed = { status: Status; scheduled_at: string };

const at = (iso: string) => new Date(iso).getTime();

// Still to be played: scheduled and puck drop is now or later.
export function isUpcoming(g: Timed, now: Date): boolean {
  return g.status === "scheduled" && at(g.scheduled_at) >= now.getTime();
}

// Scheduled but its start time has passed without the game going live or
// final: shown as "Awaiting result", never as next.
export function isAwaitingResult(g: Timed, now: Date): boolean {
  return g.status === "scheduled" && at(g.scheduled_at) < now.getTime();
}

// The schedule's landmarks: the night with a live game, the first night with
// a game still to come, and the latest night with results. The view opens at
// focusDate: live beats next, next beats latest results.
export function scheduleFocus(
  weeks: { date: string; games: Timed[] }[],
  now: Date,
): { liveDate?: string; nextDate?: string; latestDate?: string; focusDate?: string } {
  const liveDate = weeks.find((w) => w.games.some((g) => g.status === "live"))?.date;
  const nextDate = weeks.find((w) => w.games.some((g) => isUpcoming(g, now)))?.date;
  const latestDate = [...weeks].reverse().find((w) => w.games.some((g) => g.status === "final"))?.date;
  return { liveDate, nextDate, latestDate, focusDate: liveDate ?? nextDate ?? latestDate };
}

// The live game a team is playing in right now, if any.
export function teamLiveGame<G extends { home_team: { slug: string } | null; away_team: { slug: string } | null }>(
  live: G[],
  teamSlug: string,
): G | null {
  return live.find((g) => g.home_team?.slug === teamSlug || g.away_team?.slug === teamSlug) ?? null;
}
