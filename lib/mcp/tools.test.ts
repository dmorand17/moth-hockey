import { describe, expect, test } from "bun:test";
import { createMcpHandler } from "mcp-handler";
import { parseClock, runMcpTool, type GameSummary, type ScoringBackend } from "./tools";
import { registerScoringTools } from "./register";
import type { VoiceContext } from "@/lib/voice/commands";

const GAME = "11111111-1111-4111-8111-111111111111";

function ctx(): VoiceContext {
  return {
    gameId: GAME,
    home: { id: "blue", name: "Blue" },
    away: { id: "yellow", name: "Yellow" },
    homeRoster: [
      { id: "doug", name: "Doug Morand", number: 12, position: "forward" },
      { id: "avenia", name: "Matt Avenia", number: 7, position: "forward" },
    ],
    awayRoster: [{ id: "sam", name: "Sammy Goldfinger", number: 9, position: "forward" }],
    homeScore: 0,
    awayScore: 0,
    period: 2,
    clockSeconds: 600,
    running: false,
    events: [
      { id: "e1", type: "goal", team_id: "yellow", period: 1, clock_seconds: 30, scorer_name: "Sammy Goldfinger", penalty_type: null, penalty_shot_result: null },
    ],
  };
}

function backend(games: GameSummary[] = [
  { id: GAME, status: "live", scheduledAt: "2026-12-01T01:20:00Z", home: "Blue", away: "Yellow", homeScore: 0, awayScore: 0 },
]) {
  const calls: { name: string; input: unknown }[] = [];
  const ok = async () => ({ ok: true as const });
  const b: ScoringBackend = {
    listGames: async () => games,
    loadContext: async (id) => (id === GAME ? { ok: true, ctx: ctx() } : { ok: false, error: "Game not found." }),
    recordGoal: async (input) => (calls.push({ name: "recordGoal", input }), ok()),
    recordPenalty: async (input) => (calls.push({ name: "recordPenalty", input }), ok()),
    advancePeriod: async (input) => (calls.push({ name: "advancePeriod", input }), ok()),
    undoEvent: async (input) => (calls.push({ name: "undoEvent", input }), ok()),
    setClock: async (input) => (calls.push({ name: "setClock", input }), ok()),
  };
  return { b, calls };
}

describe("parseClock", () => {
  test("mm:ss only", () => {
    expect(parseClock("8:41")).toBe(521);
    expect(parseClock(undefined)).toBeNull();
    expect(parseClock("841")).toBe("invalid");
  });
});

describe("runMcpTool", () => {
  test("record_goal uses the only live game and the last saved clock", async () => {
    const { b, calls } = backend();
    const res = await runMcpTool("record_goal", { scorer: "12", assists: ["Avenia"] }, b);
    expect(res).toEqual({ ok: true, say: "Blue goal, 12 Morand, from 7 Avenia. Blue 1, Yellow 0." });
    expect(calls[0]).toEqual({
      name: "recordGoal",
      input: { gameId: GAME, teamId: "blue", scorerId: "doug", assist1Id: "avenia", assist2Id: null, period: 2, clockSeconds: 600 },
    });
  });

  test("record_goal takes a caller clock and an earlier period", async () => {
    const { b, calls } = backend();
    await runMcpTool("record_goal", { game_id: GAME, scorer: "Morand", clock: "3:05", period: 1 }, b);
    expect(calls[0].input).toMatchObject({ period: 1, clockSeconds: 185 });
  });

  test("rejects a future period and a malformed clock", async () => {
    const { b, calls } = backend();
    expect((await runMcpTool("record_goal", { scorer: "12", period: 3 }, b)).ok).toBe(false);
    expect((await runMcpTool("record_goal", { scorer: "12", clock: "99" }, b)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("record_penalty shares the voice planner", async () => {
    const { b, calls } = backend();
    const res = await runMcpTool(
      "record_penalty",
      { offender: "Goldfinger", penalty: "cross check", shot_taker: "7", shot_result: "goal" },
      b,
    );
    expect(calls[0].input).toMatchObject({ committingTeamId: "yellow", penaltyType: "cross_checking", shotTakerId: "avenia" });
    expect(res.ok && res.say).toContain("Blue 1, Yellow 0");
  });

  test("needs game_id when zero or several games are live", async () => {
    const none = backend([]);
    expect(await runMcpTool("get_game_state", {}, none.b)).toMatchObject({ ok: false });
    const two = backend([
      { id: "a", status: "live", scheduledAt: "", home: "Blue", away: "Yellow", homeScore: 0, awayScore: 0 },
      { id: "b", status: "live", scheduledAt: "", home: "Red", away: "Green", homeScore: 0, awayScore: 0 },
    ]);
    const res = await runMcpTool("undo_last_event", {}, two.b);
    expect("error" in res && res.error).toContain("game_id");
    expect(two.calls).toHaveLength(0);
  });

  test("select_game finds a game by team names", async () => {
    const { b } = backend();
    const res = await runMcpTool("select_game", { teams: "yellow blue" }, b);
    expect(res.ok && res.say).toContain(GAME);
  });

  test("pause_clock saves the given clock in the current period", async () => {
    const { b, calls } = backend();
    await runMcpTool("pause_clock", { clock: "4:00" }, b);
    expect(calls).toEqual([{ name: "setClock", input: { gameId: GAME, clockSeconds: 240, period: 2 } }]);
  });

  test("advance_period and undo_last_event reuse the voice mapping", async () => {
    const { b, calls } = backend();
    await runMcpTool("advance_period", {}, b);
    await runMcpTool("undo_last_event", {}, b);
    expect(calls).toEqual([
      { name: "advancePeriod", input: { gameId: GAME } },
      { name: "undoEvent", input: { gameId: GAME, eventId: "e1" } },
    ]);
  });
});

describe("MCP server over Streamable HTTP", () => {
  const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
    handler(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
        },
        body: JSON.stringify(body),
      }),
    );

  async function json(res: Response) {
    const text = await res.text();
    const data = text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))?.slice(5) ?? "{}";
    return JSON.parse(data);
  }

  test("lists the tools and runs record_goal end to end", async () => {
    const { b, calls } = backend();
    const handler = createMcpHandler((server) => registerScoringTools(server, b), {
      serverInfo: { name: "moth-scorekeeper", version: "test" },
    });
    const list = await json(await post(handler, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }));
    const names = list.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("record_goal");
    expect(names).toContain("list_games");
    expect(names).toContain("select_game");

    const call = await json(
      await post(handler, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "record_goal", arguments: { scorer: "12" } },
      }),
    );
    expect(JSON.parse(call.result.content[0].text)).toMatchObject({ ok: true });
    expect(calls).toHaveLength(1);
  });
});
