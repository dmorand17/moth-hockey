import { describe, expect, test } from "bun:test";
import { VOICE_HELP } from "./help";
import { VOICE_TOOLS } from "./protocol";

describe("VOICE_HELP", () => {
  test("every voice tool has a spoken example, so the list can't fall behind the agent", () => {
    const covered = new Set(VOICE_HELP.flatMap((g) => g.examples.map((e) => e.tool)));
    expect(VOICE_TOOLS.filter((t) => !covered.has(t))).toEqual([]);
  });

  test("lineup changes are their own group", () => {
    const lineup = VOICE_HELP.find((g) => g.title === "Lineup");
    expect(lineup?.examples.map((e) => e.tool)).toEqual(["show_lineup", "mark_out", "mark_in", "add_sub"]);
  });
});
