import { describe, expect, test } from "bun:test";
import { nextGame, type UpcomingGame } from "./availability";

const g = (id: string, iso: string, opponent: string | null, mine: UpcomingGame["mine"] = null): UpcomingGame => ({ id, scheduled_at: iso, opponent, location: null, mine });
const games = [
  g("g3", "2026-12-19T01:20:00Z", "Blue"), // Fri Dec 18
  g("g1", "2026-12-05T01:20:00Z", "Giants"), // Fri Dec 4, tonight
  g("g2", "2026-12-12T01:20:00Z", "Ice Holes"), // Fri Dec 11, next week
];

describe("nextGame", () => {
  test("is the earliest scheduled game, whatever the input order", () => {
    expect(nextGame(games)?.id).toBe("g1");
  });
  test("no games", () => {
    expect(nextGame([])).toBeNull();
  });
});
