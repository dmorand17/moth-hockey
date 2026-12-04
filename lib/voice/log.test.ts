import { describe, expect, test } from "bun:test";
import { toVoiceLogRows } from "./log";

const GAME = "980a4bc7-f27b-4c1c-b9c8-0adbafc99728";

describe("toVoiceLogRows", () => {
  test("keeps spoken lines and tool calls, trimmed", () => {
    expect(
      toVoiceLogRows(GAME, [
        { kind: "user", text: "  Goal Green Vipers twelve " },
        { kind: "tool", tool: "record_goal", args: { team: "Green Vipers", scorer: "12" }, result: { ok: true, say: "Logged." } },
        { kind: "agent", text: "Logged." },
      ]),
    ).toEqual([
      { game_id: GAME, kind: "user", text: "Goal Green Vipers twelve", tool: null, args: null, result: null },
      {
        game_id: GAME,
        kind: "tool",
        text: "",
        tool: "record_goal",
        args: { team: "Green Vipers", scorer: "12" },
        result: { ok: true, say: "Logged." },
      },
      { game_id: GAME, kind: "agent", text: "Logged.", tool: null, args: null, result: null },
    ]);
  });

  test("drops empty lines, unknown kinds and unknown tools", () => {
    expect(
      toVoiceLogRows(GAME, [
        { kind: "user", text: "   " },
        { kind: "system", text: "hi" },
        { kind: "tool", tool: "drop_table", args: {}, result: {} },
        "nonsense",
      ]),
    ).toEqual([]);
  });

  test("caps text length and oversized tool payloads", () => {
    const [line, call] = toVoiceLogRows(GAME, [
      { kind: "agent", text: "x".repeat(5000) },
      { kind: "tool", tool: "get_game_state", args: {}, result: { data: "y".repeat(10_000) } },
    ]);
    expect(line.text).toHaveLength(2000);
    expect(call.result).toEqual({ truncated: true });
  });

  test("rejects a bad game id and more than 20 entries per call", () => {
    expect(toVoiceLogRows("not-a-game", [{ kind: "user", text: "hi" }])).toEqual([]);
    const many = Array.from({ length: 25 }, (_, i) => ({ kind: "user", text: `line ${i}` }));
    expect(toVoiceLogRows(GAME, many)).toHaveLength(20);
  });
});
