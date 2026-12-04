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
    leaguePlayers: [
      { id: "jordan", name: "Jordan Lee" },
      { id: "chris1", name: "Chris Hall" },
      { id: "chris2", name: "Chris Wong" },
      { id: "doug", name: "Doug Morand" },
    ],
    ...over,
  };
}

type Call = { name: string; input: unknown };

function deps(result: ActionResult = { ok: true }) {
  const calls: Call[] = [];
  const running: boolean[] = [];
  const clocks: number[] = [];
  const opened: true[] = [];
  const d: VoiceDeps = {
    recordGoal: async (input) => (calls.push({ name: "recordGoal", input }), result),
    recordPenalty: async (input) => (calls.push({ name: "recordPenalty", input }), result),
    advancePeriod: async (input) => (calls.push({ name: "advancePeriod", input }), result),
    undoEvent: async (input) => (calls.push({ name: "undoEvent", input }), result),
    setRunning: (r) => running.push(r),
    applyClock: (s) => clocks.push(s),
    addToLineup: async (input) => (calls.push({ name: "addToLineup", input }), result),
    removeFromLineup: async (input) => (calls.push({ name: "removeFromLineup", input }), result),
    createPlayer: async (input) => (calls.push({ name: "createPlayer", input }), { ok: true, id: "new1" }),
    showLineup: () => opened.push(true),
  };
  return { d, calls, running, clocks, opened };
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
    const res = await runVoiceTool("record_goal", { scorer: "Goldfinger", assists: [] }, ctx(), d);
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

  test("asks for the infraction instead of saving a placeholder like \"unknown\"", async () => {
    const { d, calls } = deps();
    for (const penalty of ["unknown", "not sure", "penalty", "idk"]) {
      const res = await runVoiceTool(
        "record_penalty",
        { team: "yellow", offender: "9", penalty, shot_taker: "7", shot_result: "saved" },
        ctx(),
        d,
      );
      expect("ask" in res && res.ask).toStartWith("What was the penalty on ");
    }
    expect(calls).toHaveLength(0);
  });

  test("asks who took the penalty when only \"penalty\" is said, and writes nothing", async () => {
    const { d, calls } = deps();
    expect(await runVoiceTool("record_penalty", {}, ctx(), d)).toEqual({ ok: false, ask: "Who took the penalty?" });
    expect(await runVoiceTool("record_penalty", { team: "Yellow", offender: null }, ctx(), d)).toEqual({
      ok: false,
      ask: "Who took the penalty for Yellow?",
    });
    expect(calls).toHaveLength(0);
  });

  test("asks about assists when none were mentioned, and writes nothing", async () => {
    const { d, calls } = deps();
    for (const assists of [undefined, null]) {
      expect(await runVoiceTool("record_goal", { team: "blue", scorer: "12", assists }, ctx(), d)).toEqual({
        ok: false,
        ask: "Any assists?",
      });
    }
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
    const res = await runVoiceTool("record_goal", { team: "blue", scorer: "12", assists: [] }, ctx(), d);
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

describe("mark_out", () => {
  test("removes a checked-in player", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_out", { team: "Blue", player: "seven" }, ctx(), d);
    expect(calls).toEqual([{ name: "removeFromLineup", input: { gameId: "g1", playerId: "avenia" } }]);
    expect(res).toEqual({ ok: true, say: "7 Avenia out for Blue." });
  });

  test("asks who when no player is said", async () => {
    const { d, calls } = deps();
    expect(await runVoiceTool("mark_out", { team: "Blue" }, ctx(), d)).toEqual({ ok: false, ask: "Who's out for Blue?" });
    expect(calls).toHaveLength(0);
  });

  test("passes the server's refusal back", async () => {
    const { d } = deps({ ok: false, error: "Can't remove a player who has events recorded. Undo their events first." });
    const res = await runVoiceTool("mark_out", { player: "Goldfinger" }, ctx(), d);
    expect(res).toEqual({ ok: false, error: "Can't remove a player who has events recorded. Undo their events first." });
  });
});

describe("add_sub", () => {
  test("adds an existing league player", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("add_sub", { team: "Yellow", player: "Jordan Lee", position: "defense" }, ctx(), d);
    expect(calls).toEqual([
      { name: "addToLineup", input: { gameId: "g1", teamId: "yellow", playerId: "jordan", position: "defense" } },
    ]);
    expect(res).toEqual({ ok: true, say: "Jordan Lee in for Yellow on defense." });
  });

  test("asks for the team, the name, then the position, writing nothing", async () => {
    const { d, calls } = deps();
    expect(await runVoiceTool("add_sub", { player: "Jordan Lee" }, ctx(), d)).toEqual({
      ok: false,
      ask: "Which team is the sub for, Blue or Yellow?",
    });
    expect(await runVoiceTool("add_sub", { team: "Blue" }, ctx(), d)).toEqual({ ok: false, ask: "Who's the sub?" });
    expect(await runVoiceTool("add_sub", { team: "Blue", player: "Jordan Lee" }, ctx(), d)).toEqual({
      ok: false,
      ask: "Is Jordan Lee playing forward, defense, or goalie?",
    });
    expect(calls).toHaveLength(0);
  });

  test("asks which one when the name matches several players", async () => {
    const { d } = deps();
    const res = await runVoiceTool("add_sub", { team: "Blue", player: "Chris", position: "forward" }, ctx(), d);
    expect(res).toEqual({ ok: false, ask: "Which sub: Chris Hall, or Chris Wong?", candidates: ["Chris Hall", "Chris Wong"] });
  });

  test("refuses someone already in the lineup", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("add_sub", { team: "Yellow", player: "Doug Morand", position: "forward" }, ctx(), d);
    expect(res).toEqual({ ok: false, error: "12 Morand is already in the lineup for Blue." });
    expect(calls).toHaveLength(0);
  });

  test("confirms before creating a new player, then creates and adds them", async () => {
    const { d, calls } = deps();
    const args = { team: "Blue", player: "pat o'neil", position: "goalie" };
    expect(await runVoiceTool("add_sub", args, ctx(), d)).toEqual({
      ok: false,
      ask: "Pat O'neil isn't in the league yet. Add them to Blue as a new player, in goal?",
    });
    expect(calls).toHaveLength(0);

    const res = await runVoiceTool("add_sub", { ...args, new_player: true }, ctx(), d);
    expect(calls).toEqual([
      { name: "createPlayer", input: { firstName: "Pat", lastName: "O'neil", position: "goalie" } },
      { name: "addToLineup", input: { gameId: "g1", teamId: "blue", playerId: "new1", position: "goalie" } },
    ]);
    expect(res).toEqual({ ok: true, say: "Pat O'neil in for Blue in goal." });
  });

  test("asks for a full name before creating a new player", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("add_sub", { team: "Blue", player: "Zed", position: "forward" }, ctx(), d);
    expect(res).toEqual({ ok: false, ask: "What's the sub's first and last name?" });
    expect(calls).toHaveLength(0);
  });
});

describe("mark_in", () => {
  const bench = {
    homeBench: [
      { id: "garvin", name: "Mike Garvin", number: 9, position: "defense" as const },
      { id: "ross", name: "Ross Garvin", number: 4, position: "forward" as const },
    ],
    awayBench: [{ id: "kim", name: "Dana Kim", number: 3, position: "forward" as const }],
  };

  test("puts a benched rostered player back in at their roster position", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_in", { team: "Blue", player: "nine" }, ctx(bench), d);
    expect(calls).toEqual([
      { name: "addToLineup", input: { gameId: "g1", teamId: "blue", playerId: "garvin", position: "defense" } },
    ]);
    expect(res).toEqual({ ok: true, say: "9 Garvin back in for Blue." });
  });

  test("infers the team from a unique bench match", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_in", { player: "Dana Kim" }, ctx(bench), d);
    expect((calls[0].input as { teamId: string }).teamId).toBe("yellow");
    expect(res).toEqual({ ok: true, say: "3 Kim back in for Yellow." });
  });

  test("says so when the player is already in, and writes nothing", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_in", { team: "Blue", player: "Avenia" }, ctx(bench), d);
    expect(calls).toEqual([]);
    expect(res).toEqual({ ok: false, error: "7 Avenia is already in for Blue." });
  });

  test("offers add_sub for a league player who isn't on the roster", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_in", { team: "Blue", player: "Jordan Lee" }, ctx(bench), d);
    expect(calls).toEqual([]);
    expect(res.ok).toBe(false);
    expect("ask" in res && res.ask).toContain("isn't on");
    expect("ask" in res && res.ask).toContain("sub");
  });

  test("asks which one when two bench players match", async () => {
    const { d, calls } = deps();
    const res = await runVoiceTool("mark_in", { team: "Blue", player: "Garvin" }, ctx(bench), d);
    expect(calls).toEqual([]);
    expect("ask" in res && "candidates" in res && res.candidates?.length).toBe(2);
  });

  test("asks who when no player is said", async () => {
    const { d } = deps();
    expect(await runVoiceTool("mark_in", { team: "Blue" }, ctx(bench), d)).toEqual({ ok: false, ask: "Who's back in?" });
  });
});

describe("show_lineup", () => {
  test("opens the lineup sheet and writes nothing", async () => {
    const { d, calls, opened } = deps();
    expect(await runVoiceTool("show_lineup", {}, ctx(), d)).toEqual({ ok: true, say: "Here's the lineup." });
    expect(opened).toHaveLength(1);
    expect(calls).toEqual([]);
  });
});

describe("lineup changes open the lineup sheet first, so the change is seen", () => {
  test.each([
    ["mark_out", { team: "Blue", player: "twelve" }],
    ["mark_in", { team: "Blue", player: "Garvin" }],
    ["add_sub", { team: "Yellow", player: "Jordan Lee", position: "defense" }],
  ])("%s", async (tool, args) => {
    const { d, opened } = deps();
    await runVoiceTool(tool as never, args, ctx(), d);
    expect(opened).toHaveLength(1);
  });
});
