import { describe, expect, test } from "bun:test";
import { fail, ok } from "@/lib/action-result";
import type { MyGames, UpcomingGame } from "./availability";
import { createMilkmanRpc, type RpcDeps } from "./rpc-handlers";
import { MAX_WRITES_PER_SESSION, MILKMAN_RPC, PENDING_TTL_MS, type RpcReply } from "./rpc";
import { summary, type CheckInState } from "./checkin";
import type { CheckInBridge } from "./checkin-registry";

const game = (id: string, iso: string, opponent: string, mine: UpcomingGame["mine"] = null): UpcomingGame => ({ id, scheduled_at: iso, opponent, location: null, mine });
const T0 = new Date("2026-12-04T15:00:00Z").getTime();

function setup(over: Partial<RpcDeps> = {}, mine: MyGames = { ok: true, live: null, games: [game("g1", "2026-12-05T01:20:00Z", "Giants"), game("g2", "2026-12-12T01:20:00Z", "Blue")] }) {
  const log: string[] = [];
  const pendings: (string | null)[] = [];
  let clock = T0;
  let n = 0;
  const deps: RpcDeps = {
    navigate: (p) => log.push(`nav ${p}`),
    refresh: () => log.push("refresh"),
    listGames: async () => mine,
    preflightPost: async () => ok(),
    setAvailability: async (id, status) => (log.push(`${status} ${id}`), ok()),
    post: async (b) => (log.push(`post ${b}`), ok("Posted")),
    onPending: (l) => pendings.push(l),
    now: () => clock,
    newId: () => `id${++n}`,
    ...over,
  };
  const rpc = createMilkmanRpc(deps);
  const call = (method: string, payload: unknown): Promise<RpcReply> => rpc.handle(method, JSON.stringify(payload));
  return { rpc, call, log, pendings, tick: (ms: number) => (clock += ms) };
}

describe("navigate", () => {
  test("goes only to allowlisted pages", async () => {
    const s = setup();
    expect(await s.call(MILKMAN_RPC.navigate, { page: "standings" })).toMatchObject({ ok: true });
    expect(await s.call(MILKMAN_RPC.navigate, { page: "/admin" })).toMatchObject({ ok: false });
    expect(s.log).toEqual(["nav /standings"]);
  });
});

describe("mark in or out", () => {
  test("prepare writes nothing; confirm writes once, as out", async () => {
    const s = setup();
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(r).toMatchObject({ ok: true, pendingId: "id1", say: expect.stringContaining("Mark you out") });
    expect(s.log).toEqual([]);
    expect(s.pendings.at(-1)).toMatch(/Mark me out:.*Giants/);
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: true, say: expect.stringContaining("You're out") });
    expect(s.log).toEqual(["out g1", "refresh"]);
    expect(s.pendings.at(-1)).toBeNull();
    // Replay does nothing.
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: false });
    expect(s.log).toEqual(["out g1", "refresh"]);
  });
  test("mark in uses the next game too and calls setAvailability with in", async () => {
    const s = setup();
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "in" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("Mark you in") });
    expect(s.pendings.at(-1)).toMatch(/Mark me in:.*Giants/);
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: true, say: expect.stringContaining("You're in") });
    expect(s.log).toEqual(["in g1", "refresh"]);
  });
  test("a later game is refused: only the next game can be changed", async () => {
    const s = setup();
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "future", when: "Blue" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("only change your next game") });
    expect(s.pendings).toEqual([]);
    expect(s.log).toEqual([]);
  });
  test("a live game is skipped: the next game is the Account-page next scheduled game", async () => {
    const s = setup(undefined, { ok: true, live: { opponent: "Giants" }, games: [game("g2", "2026-12-12T01:20:00Z", "Blue")] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("Blue") });
    await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" });
    expect(s.log[0]).toBe("out g2");
  });
  test("no upcoming games and a live game: availability is locked", async () => {
    const s = setup(undefined, { ok: true, live: { opponent: "Giants" }, games: [] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("already started") });
  });
  test("already in or out needs no write", async () => {
    const s = setup(undefined, { ok: true, live: null, games: [game("g1", "2026-12-05T01:20:00Z", "Giants", "out")] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("already marked out") });
    expect((r as { pendingId?: string }).pendingId).toBeUndefined();
    const inn = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "in" });
    expect(inn).toMatchObject({ ok: true, pendingId: "id1", say: expect.stringContaining("Mark you in") });
  });
  test("server refusal is relayed and not retried", async () => {
    const s = setup({ setAvailability: async () => fail("You're not on a team in this game.") });
    await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toEqual({ ok: false, error: "You're not on a team in this game." });
    expect(s.log).toEqual([]);
  });
  test("not linked is a spoken error", async () => {
    const s = setup(undefined, { ok: false, error: "Your account isn't linked to a player yet." });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" })).toMatchObject({ ok: false });
  });
  test("missing status is rejected", async () => {
    const s = setup();
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, {})).toMatchObject({ ok: false });
  });
});

describe("board post", () => {
  test("posts exactly the prepared text after confirm, then shows the board", async () => {
    const s = setup();
    const r = await s.call(MILKMAN_RPC.boardPrepare, { body: " Great   game tonight " });
    expect(r).toEqual({ ok: true, say: "Great game tonight", pendingId: "id1" });
    expect(s.log).toEqual([]);
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toEqual({ ok: true, say: "Posted." });
    expect(s.log).toEqual(["post Great game tonight", "nav /", "refresh"]);
  });
  test("preflight failure (not linked) stops before any read-back", async () => {
    const s = setup({ preflightPost: async () => fail("Only linked players can post to the board.") });
    const r = await s.call(MILKMAN_RPC.boardPrepare, { body: "hi" });
    expect(r).toMatchObject({ ok: false, error: "Only linked players can post to the board." });
    expect(s.pendings).toEqual([]);
  });
  test("a second prepare replaces the first; the old id is dead", async () => {
    const s = setup();
    await s.call(MILKMAN_RPC.boardPrepare, { body: "first" });
    await s.call(MILKMAN_RPC.boardPrepare, { body: "second" });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: false });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id2" })).toMatchObject({ ok: true });
    expect(s.log[0]).toBe("post second");
  });
  test("too long and empty are rejected", async () => {
    const s = setup();
    expect(await s.call(MILKMAN_RPC.boardPrepare, { body: "a".repeat(501) })).toMatchObject({ ok: false });
    expect(await s.call(MILKMAN_RPC.boardPrepare, { body: "  " })).toMatchObject({ ok: false });
  });
});

describe("pending lifecycle and caps", () => {
  test("confirm after the TTL does nothing", async () => {
    const s = setup();
    await s.call(MILKMAN_RPC.boardPrepare, { body: "late" });
    s.tick(PENDING_TTL_MS + 1);
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: false });
    expect(s.log).toEqual([]);
  });
  test("cancel clears the pending action", async () => {
    const s = setup();
    await s.call(MILKMAN_RPC.boardPrepare, { body: "nope" });
    await s.call(MILKMAN_RPC.cancel, {});
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: false });
    expect(s.log).toEqual([]);
  });
  test("confirm with no id or a wrong id never writes", async () => {
    const s = setup();
    await s.call(MILKMAN_RPC.boardPrepare, { body: "x" });
    expect(await s.call(MILKMAN_RPC.confirm, {})).toMatchObject({ ok: false });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "other" })).toMatchObject({ ok: false });
    expect(s.log).toEqual([]);
  });
  test("writes per session are capped", async () => {
    const s = setup();
    for (let i = 1; i <= MAX_WRITES_PER_SESSION; i++) {
      const r = (await s.call(MILKMAN_RPC.boardPrepare, { body: `m${i}` })) as { pendingId: string };
      await s.call(MILKMAN_RPC.confirm, { pendingId: r.pendingId });
    }
    expect(await s.call(MILKMAN_RPC.boardPrepare, { body: "one more" })).toMatchObject({ ok: false });
    expect(s.log.filter((l) => l.startsWith("post"))).toHaveLength(MAX_WRITES_PER_SESSION);
  });
  test("unknown methods and thrown errors become spoken errors", async () => {
    const s = setup({ listGames: async () => { throw new Error("boom"); } });
    expect(await s.rpc.handle("milkman.hack", "{}")).toMatchObject({ ok: false });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" })).toMatchObject({ ok: false, error: "Something went wrong on my end." });
  });
});

describe("check-in", () => {
  const OFF: RpcReply = { ok: false, error: "Open the game's check-in screen on the Score page first." };
  function bridgeFor(dirty = false) {
    let current: CheckInState = {
      home: { team: { id: "blue", name: "Blue" }, players: [
        { id: "doug", name: "Doug Morand", number: 12, position: "forward", isSub: false },
        { id: "iggy", name: "Iggy Iglesias", number: 30, position: "goalie", isSub: false },
      ] },
      away: { team: { id: "yellow", name: "Yellow" }, players: [{ id: "joon", name: "Joon Park", number: 1, position: "goalie", isSub: false }] },
      checked: new Set(["doug", "iggy", "joon"]),
      addable: [{ id: "jordan", name: "Jordan Lee" }],
    };
    const applied: CheckInState[] = [];
    const bridge: CheckInBridge = {
      read: () => current,
      apply: (next) => (applied.push(next), (current = next)),
      dirty: () => dirty || applied.length > 0,
    };
    return { bridge, applied, state: () => current };
  }

  test("every check-in method needs the screen open", async () => {
    const s = setup({ checkIn: () => null });
    expect(await s.call(MILKMAN_RPC.checkinRead, {})).toEqual(OFF);
    expect(await s.call(MILKMAN_RPC.checkinSet, { player: "twelve", status: "out" })).toEqual(OFF);
    expect(await s.call(MILKMAN_RPC.checkinAddSub, { team: "Blue", player: "Jordan Lee", position: "forward" })).toEqual(OFF);
  });

  test("read says the summary", async () => {
    const b = bridgeFor();
    const s = setup({ checkIn: () => b.bridge });
    expect(await s.call(MILKMAN_RPC.checkinRead, {})).toEqual({ ok: true, say: summary(b.state()) });
  });

  test("set applies the change, with no confirm step and no write cap", async () => {
    const b = bridgeFor();
    const s = setup({ checkIn: () => b.bridge });
    for (let i = 0; i < MAX_WRITES_PER_SESSION + 2; i++) {
      const status = i % 2 === 0 ? "out" : "in";
      expect(await s.call(MILKMAN_RPC.checkinSet, { team: "Blue", player: "twelve", status })).toEqual({ ok: true, say: `12 Morand ${status} for Blue.` });
    }
    expect(b.applied.length).toBe(MAX_WRITES_PER_SESSION + 2);
    expect(s.log).toEqual([]);
  });

  test("add sub applies a ticked sub", async () => {
    const b = bridgeFor();
    const s = setup({ checkIn: () => b.bridge });
    expect(await s.call(MILKMAN_RPC.checkinAddSub, { team: "Blue", player: "Jordan Lee", position: "forward" })).toMatchObject({ ok: true });
    expect(b.state().checked.has("jordan")).toBe(true);
  });

  test("mark me out on the check-in screen changes my row, not my availability", async () => {
    const b = bridgeFor();
    let listed = 0;
    const s = setup({ checkIn: () => b.bridge, myPlayerId: "doug", listGames: async () => (listed++, { ok: true, live: null, games: [] }) });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" });
    expect(r).toEqual({ ok: true, say: "You're out for Blue." });
    expect(b.state().checked.has("doug")).toBe(false);
    expect(listed).toBe(0);
    expect(s.log).toEqual([]);
    expect(s.pendings).toEqual([]);
  });

  test("mark me out with no linked player says so", async () => {
    const b = bridgeFor();
    const s = setup({ checkIn: () => b.bridge, myPlayerId: null });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out" })).toEqual({
      ok: false,
      error: "You're not linked to a player, so I can't find you on the list.",
    });
    expect(b.applied).toEqual([]);
  });

  test("won't leave the page while check-in changes are unsaved", async () => {
    const dirty = bridgeFor(true);
    const s = setup({ checkIn: () => dirty.bridge });
    expect(await s.call(MILKMAN_RPC.navigate, { page: "standings" })).toEqual({
      ok: false,
      error: "Tap Start game first, or I'd lose your check-in changes.",
    });
    expect(s.log).toEqual([]);
    const clean = bridgeFor(false);
    const s2 = setup({ checkIn: () => clean.bridge });
    expect(await s2.call(MILKMAN_RPC.navigate, { page: "standings" })).toMatchObject({ ok: true });
    expect(s2.log).toEqual(["nav /standings"]);
  });

  test("a call after the screen closed (game started) is the off-screen error, not a throw", async () => {
    const b = bridgeFor();
    let open = true;
    const s = setup({ checkIn: () => (open ? b.bridge : null) });
    expect(await s.call(MILKMAN_RPC.checkinSet, { player: "Morand", status: "out" })).toMatchObject({ ok: true });
    open = false;
    expect(await s.call(MILKMAN_RPC.checkinSet, { player: "Morand", status: "in" })).toEqual(OFF);
  });
});

describe("check-in and other writes", () => {
  test("a confirmed post doesn't open the board while check-in changes are unsaved", async () => {
    const bridge: CheckInBridge = { read: () => { throw new Error("unused"); }, apply: () => {}, dirty: () => true };
    const s = setup({ checkIn: () => bridge });
    const r = await s.call(MILKMAN_RPC.boardPrepare, { body: "Puck drop pushed to 9:15" });
    expect(r).toMatchObject({ ok: true, pendingId: "id1" });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: true });
    expect(s.log).toEqual(["post Puck drop pushed to 9:15", "refresh"]);
  });
});
