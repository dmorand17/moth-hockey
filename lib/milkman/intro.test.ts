import { describe, expect, test } from "bun:test";
import { milkmanIntro } from "./intro";

describe("milkmanIntro", () => {
  test("a linked player hears their name and the write actions", () => {
    expect(milkmanIntro({ firstName: "Doug", canScore: false })).toEqual([
      "Hey Doug, I'm the Milkman. Ask me about standings, the schedule, stats or rosters.",
      "I can mark you in or out of your next game, or post to the board.",
    ]);
  });

  test("a member not linked to a player gets lookups only", () => {
    expect(milkmanIntro({ firstName: null, canScore: false })).toEqual([
      "Hey, I'm the Milkman. Ask me about standings, the schedule, stats or rosters.",
    ]);
  });

  test("scorekeepers and admins also hear about check-in", () => {
    const lines = milkmanIntro({ firstName: "Doug", canScore: true });
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe("On a game's check-in screen, I can run check-in with you.");
    expect(milkmanIntro({ firstName: null, canScore: true })).toHaveLength(2);
  });
});
