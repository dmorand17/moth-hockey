import { describe, expect, test } from "bun:test";
import { runVoiceTool, type VoiceContext, type VoiceDeps } from "./commands";
import type { ActionResult } from "@/lib/action-result";

function ctx(over: Partial<VoiceContext> = {}): VoiceContext {
  return {
    gameId: "g1",
    home: { id: "blue", name: "Blue" },
    away: { id: "yellow", name: "Yellow" },
    homeRoster: [
      { id: "doug", name: "Doug Morand", number: 12, position: "forward" },
      { id: "avenia", name: "Matt Avenia", number: 7, position: "forward" },
      { id: "pace", name: "Nick Pace", number: 22, position: "defense" },
      { id: "iggy", name: "Iggy Iglesias", number: 30, position: "goalie" },
    ],
    awayRoster: [
      { id: "sam", name: "Sammy Goldfinger", number: 9, position: "forward" },
      { id: "nick2", name: "Nick Odierno", number: 12, position: "forward" },
      { id: "joon", name: "Joon Park", number: 1, position: "goalie" },
    ],
    homeScore: 1,
    awayScore: 1,
    period: 2,
    clockSeconds: 521,
    running: false,
    events: [],
    ...over,
  };
}

type Call = { name: string; input: unknown };

function deps(result: ActionResult = { ok: true }) {
  const calls: Call[] = [];
  const running: boolean[] = [];
  const clocks: number[] = [];
  const d: VoiceDeps = {
    recordGoal: async (input) => (calls.push({ name: "recordGoal", input }), result),
    recordPenalty: async (input) => (calls.push({ name: "recordPenalty", input }), result),
    advancePeriod: async (input) => (calls.push({ name: "advancePeriod", input }), result),
    undoEvent: async (input) => (calls.push({ name: "undoEvent", input }), result),
    setRunning: (r) => running.push(r),
    applyClock: (s) => clocks.push(s),
    openLineup: () => calls.push({ name: "openLineup", input: null }),
  };
  return { d, calls, running, clocks };
}

describe("record_goal", () => {
  test("maps a spoken goal to recordGoal with ids, period and press-time clock", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { team: "blue", scorer: "12", assists: ["7", "22"] }, ctx(), d);
    expect(calls).toEqual([
      {
        name: "recordGoal",
        input: { gameId: "g1", teamId: "blue", scorerId: "doug", assist1Id: "avenia", assist2Id: "pace", period: 2, clockSeconds: 521 },
      },
    ]);
    expect(res).toEqual({ ok: true, say: "Blue goal, 12 Morand, from 7 Avenia and 22 Pace. Blue 2, Yellow 1." });
  });

  test("infers the team from a unique scorer name", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { scorer: "Goldfinger" }, ctx(), d);
    expect((calls[0].input as { teamId: string }).teamId).toBe("yellow");
    expect(res.ok && res.say).toBe("Yellow goal, 9 Goldfinger, unassisted. Blue 1, Yellow 2.");
  });

  test("asks who scored when only the team is said, and writes nothing", async () => {
    const { d, calls } = deps();
    for (const scorer of [undefined, null, "", "null", "None"]) {
      const res = await runVoiceTool("record_goal", { team: "Yellow", scorer }, ctx(), d);
      expect(res).toEqual({ ok: false, ask: "Who scored for Yellow?" });
    }
    expect((await runVoiceTool("record_goal", {}, ctx(), d)) as unknown).toEqual({ ok: false, ask: "Who scored?" });
    expect(calls).toHaveLength(0);
  });

  test("asks which team when a number exists on both", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { scorer: "12" }, ctx(), d);
    expect(calls).toHaveLength(0);
    expect(res.ok).toBe(false);
    expect("ask" in res && res.ask).toContain("Which team");
  });

  test("asks when a name is ambiguous, and writes nothing", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { team: "yellow", scorer: "Nick" }, ctx({
      awayRoster: [
        { id: "n1", name: "Nick Odierno", number: 12, position: "forward" },
        { id: "n2", name: "Nick Pace", number: 4, position: "forward" },
      ],
    }), d);
    expect(calls).toHaveLength(0);
    expect("ask" in res && res.candidates).toEqual(["12 Odierno", "4 Pace"]);
  });

  test("rejects an assist that is the scorer", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { team: "blue", scorer: "12", assists: ["Morand"] }, ctx(), d);
    expect(calls).toHaveLength(0);
    expect("ask" in res).toBe(true);
  });

  test("only looks for assists on the scoring team", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("record_goal", { team: "blue", scorer: "12", assists: ["Goldfinger"] }, ctx(), d);
    expect(calls).toHaveLength(0);
    expect("ask" in res && res.ask).toContain("couldn't find");
  });

  test("passes a server action error back to the agent", async () => {
    const { d } = deps({ ok: false, error: "Game is final; not editable." });
    const res = await runVoiceTool("record_goal", { team: "blue", scorer: "12" }, ctx(), d);
    expect(res).toEqual({ ok: false, error: "Game is final; not editable." });
  });
});

describe("record_penalty", () => {
  test("maps to recordPenalty with the shooter from the other team", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool(
      "record_penalty",
      { team: "yellow", offender: "9", penalty: "high stick", shot_taker: "Avenia", shot_result: "saved" },
      ctx(),
      d,
    );
    expect(calls[0]).toEqual({
      name: "recordPenalty",
      input: {
        gameId: "g1",
        committingTeamId: "yellow",
        offenderId: "sam",
        penaltyType: "high_sticking",
        penaltyTypeOther: null,
        shotTakerId: "avenia",
        shotResult: "saved",
        period: 2,
        clockSeconds: 521,
      },
    });
    expect(res.ok && res.say).toBe("Yellow penalty, 9 Goldfinger, high sticking. Shot by 7 Avenia, saved.");
  });

  test("a scored penalty shot reads back the new score", async () => {
    const { d } = deps();
    const res = await runVoiceTool(
      "record_penalty",
      { team: "yellow", offender: "Goldfinger", penalty: "trip", shot_taker: "12", shot_result: "goal" },
      ctx(),
      d,
    );
    expect(res.ok && res.say).toContain("Blue 2, Yellow 1");
  });

  test("asks for the shooter, then the result, before writing", async () => {
    const { d, calls } = deps();
    const a = await runVoiceTool("record_penalty", { team: "yellow", offender: "9", penalty: "tripping" }, ctx(), d);
    expect("ask" in a && a.ask).toBe("Who took the penalty shot for Blue?");
    const b = await runVoiceTool("record_penalty", { team: "yellow", offender: "9", penalty: "tripping", shot_taker: "7" }, ctx(), d);
    expect("ask" in b && b.ask).toContain("score, or was it saved");
    expect(calls).toHaveLength(0);
  });

  test("unknown penalties become other with the spoken words", async () => {
    const { d, calls } = deps();
    await runVoiceTool(
      "record_penalty",
      { team: "blue", offender: "12", penalty: "too many men", shot_taker: "9", shot_result: "saved" },
      ctx(),
      d,
    );
    expect(calls[0].input).toMatchObject({ penaltyType: "other", penaltyTypeOther: "too many men" });
  });
});

describe("clock and period", () => {
  test("start_period and resume_clock start the local clock", async () => {
    const { d, running } = deps();
    expect(await runVoiceTool("start_period", {}, ctx(), d)).toEqual({ ok: true, say: "Second period started." });
    await runVoiceTool("resume_clock", {}, ctx(), d);
    expect(running).toEqual([true, true]);
  });

  test("pause_clock stops it", async () => {
    const { d, running } = deps();
    const res = await runVoiceTool("pause_clock", {}, ctx({ running: true }), d);
    expect(running).toEqual([false]);
    expect(res.ok && res.say).toBe("Clock stopped, 8:41 second period.");
  });

  test("set_clock sets the clock from a spoken M:SS", async () => {
    const { d, clocks } = deps();
    expect(await runVoiceTool("set_clock", { clock: "10:02" }, ctx(), d)).toEqual({ ok: true, say: "Clock set to 10:02." });
    expect(clocks).toEqual([602]);
  });

  test("set_clock rejects a clock it can't read, and the shootout", async () => {
    const { d, clocks } = deps();
    expect((await runVoiceTool("set_clock", { clock: "ten" }, ctx(), d)).ok).toBe(false);
    expect((await runVoiceTool("set_clock", { clock: "10:75" }, ctx(), d)).ok).toBe(false);
    expect((await runVoiceTool("set_clock", { clock: "4:00" }, ctx({ period: 5 }), d)).ok).toBe(false);
    expect(clocks).toEqual([]);
  });

  test("won't start a clock at zero", async () => {
    const { d, running } = deps();
    const res = await runVoiceTool("start_period", {}, ctx({ clockSeconds: 0 }), d);
    expect(res.ok).toBe(false);
    expect(running).toEqual([]);
  });

  test("advance_period stops the clock and calls advancePeriod", async () => {
    const { d, calls, running } = deps();
    const res = await runVoiceTool("advance_period", {}, ctx(), d);
    expect(running).toEqual([false]);
    expect(calls).toEqual([{ name: "advancePeriod", input: { gameId: "g1" } }]);
    expect(res.ok && res.say).toBe("End of second period. Ready for third period.");
  });

  test("won't advance past regulation when the game isn't tied", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("advance_period", {}, ctx({ period: 3, homeScore: 3 }), d);
    expect(res.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("undo_last_event", () => {
  test("undoes the newest event", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool(
      "undo_last_event",
      {},
      ctx({
        events: [
          { id: "e2", type: "goal", team_id: "blue", period: 2, clock_seconds: 500, scorer_name: "Doug Morand", penalty_type: null, penalty_shot_result: null },
          { id: "e1", type: "penalty", team_id: "yellow", period: 1, clock_seconds: 300, scorer_name: "Sammy Goldfinger", penalty_type: "tripping", penalty_shot_result: "saved" },
        ],
      }),
      d,
    );
    expect(calls).toEqual([{ name: "undoEvent", input: { gameId: "g1", eventId: "e2" } }]);
    expect(res.ok && res.say).toBe("Removed Blue goal by Doug Morand.");
  });

  test("with no events, does nothing", async () => {
    const { d, calls } = deps();
    expect((await runVoiceTool("undo_last_event", {}, ctx(), d)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("get_game_state", () => {
  test("returns score, clock and rosters, and writes nothing", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("get_game_state", {}, ctx(), d);
    expect(calls).toHaveLength(0);
    const data = (res as { data: { clock: string; home: { roster: unknown[] } } }).data;
    expect(data.clock).toBe("8:41");
    expect(data.home.roster).toHaveLength(4);
  });
});

describe("open_lineup", () => {
  test("opens the lineup editor and writes nothing", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("open_lineup", {}, ctx(), d);
    expect(calls).toEqual([{ name: "openLineup", input: null }]);
    expect(res).toEqual({ ok: true, say: "Lineup is open." });
  });
});
