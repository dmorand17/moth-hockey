import { describe, expect, test } from "bun:test";
import { milkmanIntro } from "./intro";

const labels = (i: ReturnType<typeof milkmanIntro>) => i.items.map((x) => x.label);

describe("milkmanIntro", () => {
  test("greets with the same line the Milkman speaks", () => {
    expect(milkmanIntro({ firstName: "Doug", canScore: false }).greeting).toBe(
      "Hey Doug, Virtual Milkman here. What can I do for you?",
    );
    expect(milkmanIntro({ firstName: null, canScore: false }).greeting).toBe(
      "Hey, Virtual Milkman here. What can I do for you?",
    );
  });

  test("everyone can look things up and open pages", () => {
    expect(labels(milkmanIntro({ firstName: null, canScore: false }))).toEqual([
      "Standings, schedule, stats and rosters",
      "Open a page",
    ]);
  });

  test("a linked player can also mark in or out and post", () => {
    expect(labels(milkmanIntro({ firstName: "Doug", canScore: false }))).toEqual([
      "Standings, schedule, stats and rosters",
      "Open a page",
      "Mark you in or out of your next game",
      "Post to the board",
    ]);
  });

  test("scorekeepers and admins also get check-in, with an example", () => {
    const items = milkmanIntro({ firstName: null, canScore: true }).items;
    expect(items.at(-1)).toEqual({ label: "Check players in or out (on a game's check-in screen in Score)", example: "Garvin's out" });
    expect(items.every((x) => x.example.length > 0)).toBe(true);
  });

  test("only reads, page opens and confirmed writes can be tapped to start a call", () => {
    const items = milkmanIntro({ firstName: "Doug", canScore: true }).items;
    expect(items.filter((x) => x.tap).map((x) => x.example)).toEqual(["Who leads in goals?", "Open the standings", "Mark me out"]);
  });
});
