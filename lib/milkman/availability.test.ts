import { describe, expect, test } from "bun:test";
import { pickAvailabilityGame, type UpcomingGame } from "./availability";

// 2026-12-04 is a Friday. 8:20 PM Eastern (EST) = 01:20Z the next day.
const now = new Date("2026-12-04T15:00:00Z");
const g = (id: string, iso: string, opponent: string | null, mine: UpcomingGame["mine"] = null): UpcomingGame => ({ id, scheduled_at: iso, opponent, location: null, mine });
const games = [
  g("g3", "2026-12-19T01:20:00Z", "Blue"), // Fri Dec 18
  g("g1", "2026-12-05T01:20:00Z", "Giants"), // Fri Dec 4, tonight
  g("g2", "2026-12-12T01:20:00Z", "Ice Holes"), // Fri Dec 11, next week
];

describe("pickAvailabilityGame", () => {
  test("current is the earliest scheduled game, whatever the input order", () => {
    expect(pickAvailabilityGame(games, { game: "current", when: null }, now)).toMatchObject({ kind: "game", game: { id: "g1" } });
  });
  test("no games", () => {
    expect(pickAvailabilityGame([], { game: "current", when: null }, now).kind).toBe("none");
    expect(pickAvailabilityGame([games[1]], { game: "future", when: null }, now).kind).toBe("none");
  });
  test("future with one candidate picks it", () => {
    expect(pickAvailabilityGame([games[1], games[2]], { game: "future", when: null }, now)).toMatchObject({ kind: "game", game: { id: "g2" } });
  });
  test("future with several candidates and no hint asks, listing them", () => {
    const r = pickAvailabilityGame(games, { game: "future", when: null }, now);
    expect(r.kind).toBe("ask");
    if (r.kind === "ask") {
      expect(r.question).toContain("Ice Holes");
      expect(r.question).toContain("Blue");
      expect(r.question).not.toContain("Giants");
    }
  });
  test("matches by opponent, date, weekday-less week words, and ordinals", () => {
    const pick = (when: string) => pickAvailabilityGame(games, { game: "future", when }, now);
    expect(pick("the Blue game")).toMatchObject({ kind: "game", game: { id: "g3" } });
    expect(pick("December 18")).toMatchObject({ kind: "game", game: { id: "g3" } });
    expect(pick("dec 11th")).toMatchObject({ kind: "game", game: { id: "g2" } });
    expect(pick("the 18th")).toMatchObject({ kind: "game", game: { id: "g3" } });
    expect(pick("next week")).toMatchObject({ kind: "game", game: { id: "g2" } });
    expect(pick("the second one")).toMatchObject({ kind: "game", game: { id: "g3" } });
    expect(pick("against ice holes")).toMatchObject({ kind: "game", game: { id: "g2" } });
  });
  test("a weekday shared by several games asks which", () => {
    const r = pickAvailabilityGame(games, { game: "future", when: "Friday" }, now);
    expect(r.kind).toBe("ask");
  });
  test("an unmatched hint asks with the list instead of guessing", () => {
    const r = pickAvailabilityGame(games, { game: "future", when: "the Zamboni game" }, now);
    expect(r.kind).toBe("ask");
  });
});
