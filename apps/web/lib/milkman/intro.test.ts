import { describe, expect, test } from "bun:test";
import { milkmanIntro } from "./intro";

const labels = (i: ReturnType<typeof milkmanIntro>) => i.items.map((x) => x.label);

describe("milkmanIntro", () => {
  test("greets as the Milkman", () => {
    expect(milkmanIntro({ firstName: "Doug", canScore: false }).greeting).toBe(
      "Hey Doug, the Milkman here. What can I do for you?",
    );
    expect(milkmanIntro({ firstName: null, canScore: false }).greeting).toBe(
      "Hey, the Milkman here. What can I do for you?",
    );
  });

  test("everyone can look things up and open pages", () => {
    expect(labels(milkmanIntro({ firstName: null, canScore: false }))).toEqual([
      "Standings, schedule, stats and rosters",
      "Open a page",
    ]);
  });

  test("a linked player gets three bullets: in or out and posting share one", () => {
    expect(labels(milkmanIntro({ firstName: "Doug", canScore: false }))).toEqual([
      "Standings, schedule, stats and rosters",
      "Open a page",
      "Mark you in or out of your next game, or post to the board",
    ]);
  });

  test("scorekeepers and admins also get check-in, in plain words", () => {
    const items = milkmanIntro({ firstName: null, canScore: true }).items;
    expect(items.at(-1)).toEqual({ label: "Check players in before a game", example: "Garvin's out" });
    expect(items.every((x) => x.example.length > 0)).toBe(true);
    expect(milkmanIntro({ firstName: "Doug", canScore: false }).items.some((x) => x.example === "Garvin's out")).toBe(false);
  });

  test("only reads, page opens and confirmed writes can be tapped to start a call", () => {
    const items = milkmanIntro({ firstName: "Doug", canScore: true }).items;
    expect(items.filter((x) => x.tap).map((x) => x.example)).toEqual(["Who leads in goals?", "Open the standings", "Mark me out"]);
  });
});
