import { describe, expect, test } from "bun:test";
import { isAwaitingResult, isUpcoming, scheduleFocus, teamLiveGame } from "./game-status";

const NOW = new Date("2026-06-10T20:00:00Z");
const g = (status: "scheduled" | "live" | "final", scheduled_at: string) => ({ status, scheduled_at });

describe("isUpcoming / isAwaitingResult", () => {
  test("a scheduled game at or after now is upcoming", () => {
    expect(isUpcoming(g("scheduled", "2026-06-10T20:00:00Z"), NOW)).toBe(true);
    expect(isUpcoming(g("scheduled", "2026-06-17T20:00:00Z"), NOW)).toBe(true);
    expect(isAwaitingResult(g("scheduled", "2026-06-17T20:00:00Z"), NOW)).toBe(false);
  });

  test("a past-due scheduled game is awaiting a result, never upcoming", () => {
    const past = g("scheduled", "2026-06-03T20:00:00Z");
    expect(isUpcoming(past, NOW)).toBe(false);
    expect(isAwaitingResult(past, NOW)).toBe(true);
  });

  test("live and final games are neither", () => {
    for (const s of ["live", "final"] as const) {
      const x = g(s, "2026-06-03T20:00:00Z");
      expect(isUpcoming(x, NOW)).toBe(false);
      expect(isAwaitingResult(x, NOW)).toBe(false);
    }
  });
});

describe("scheduleFocus", () => {
  const week = (date: string, games: ReturnType<typeof g>[]) => ({ date, games });

  test("a live night beats next up and is the focus", () => {
    const weeks = [
      week("2026-06-03", [g("final", "2026-06-03T20:00:00Z")]),
      week("2026-06-10", [g("live", "2026-06-10T19:00:00Z"), g("scheduled", "2026-06-10T21:00:00Z")]),
      week("2026-06-17", [g("scheduled", "2026-06-17T20:00:00Z")]),
    ];
    expect(scheduleFocus(weeks, NOW)).toEqual({
      liveDate: "2026-06-10",
      nextDate: "2026-06-10", // the 21:00 game is still to come; the view shows LIVE, not Next up
      latestDate: "2026-06-03",
      focusDate: "2026-06-10",
    });
  });

  test("next up is the first night with a game still to come, skipping past-due nights", () => {
    const weeks = [
      week("2026-06-03", [g("scheduled", "2026-06-03T20:00:00Z")]), // awaiting result
      week("2026-06-17", [g("scheduled", "2026-06-17T20:00:00Z")]),
    ];
    const f = scheduleFocus(weeks, NOW);
    expect(f.liveDate).toBeUndefined();
    expect(f.nextDate).toBe("2026-06-17");
    expect(f.focusDate).toBe("2026-06-17");
  });

  test("falls back to the latest results night once nothing is left to play", () => {
    const weeks = [
      week("2026-05-27", [g("final", "2026-05-27T20:00:00Z")]),
      week("2026-06-03", [g("final", "2026-06-03T20:00:00Z")]),
    ];
    expect(scheduleFocus(weeks, NOW).focusDate).toBe("2026-06-03");
  });

  test("empty schedule has no focus", () => {
    expect(scheduleFocus([], NOW).focusDate).toBeUndefined();
  });
});

describe("teamLiveGame", () => {
  const live = [
    { id: "1", home_team: { slug: "bruisers" }, away_team: { slug: "pucks" } },
    { id: "2", home_team: { slug: "ice-holes" }, away_team: null },
  ];
  test("finds the live game a team is playing in, home or away", () => {
    expect(teamLiveGame(live, "pucks")?.id).toBe("1");
    expect(teamLiveGame(live, "ice-holes")?.id).toBe("2");
  });
  test("null when the team isn't playing", () => {
    expect(teamLiveGame(live, "wolves")).toBeNull();
  });
});
