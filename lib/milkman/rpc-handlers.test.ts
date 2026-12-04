import { describe, expect, test } from "bun:test";
import { fail, ok } from "@/lib/action-result";
import type { MyGames, UpcomingGame } from "./availability";
import { createMilkmanRpc, type RpcDeps } from "./rpc-handlers";
import { MAX_WRITES_PER_SESSION, MILKMAN_RPC, PENDING_TTL_MS, type RpcReply } from "./rpc";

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
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" });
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
  test("mark in uses the same game pick and calls setAvailability with in", async () => {
    const s = setup();
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "in", game: "current" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("Mark you in") });
    expect(s.pendings.at(-1)).toMatch(/Mark me in:.*Giants/);
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toMatchObject({ ok: true, say: expect.stringContaining("You're in") });
    expect(s.log).toEqual(["in g1", "refresh"]);
  });
  test("future asks which game when several, then resolves", async () => {
    const s = setup(undefined, { ok: true, live: null, games: [game("g1", "2026-12-05T01:20:00Z", "Giants"), game("g2", "2026-12-12T01:20:00Z", "Blue"), game("g3", "2026-12-19T01:20:00Z", "Ice Holes")] });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "future" })).toMatchObject({ ok: false, ask: expect.stringContaining("Which game") });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "future", when: "Ice Holes" })).toMatchObject({ ok: true });
    await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" });
    expect(s.log[0]).toBe("out g3");
  });
  test("a live game does not steal current: current is the Account-page next scheduled game", async () => {
    const s = setup(undefined, { ok: true, live: { opponent: "Giants" }, games: [game("g2", "2026-12-12T01:20:00Z", "Blue")] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("Blue") });
    await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" });
    expect(s.log[0]).toBe("out g2");
  });
  test("no upcoming games and a live game: availability is locked", async () => {
    const s = setup(undefined, { ok: true, live: { opponent: "Giants" }, games: [] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("already started") });
  });
  test("already in or out needs no write", async () => {
    const s = setup(undefined, { ok: true, live: null, games: [game("g1", "2026-12-05T01:20:00Z", "Giants", "out")] });
    const r = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" });
    expect(r).toMatchObject({ ok: true, say: expect.stringContaining("already marked out") });
    expect((r as { pendingId?: string }).pendingId).toBeUndefined();
    const inn = await s.call(MILKMAN_RPC.availabilityPrepare, { status: "in", game: "current" });
    expect(inn).toMatchObject({ ok: true, pendingId: "id1", say: expect.stringContaining("Mark you in") });
  });
  test("server refusal is relayed and not retried", async () => {
    const s = setup({ setAvailability: async () => fail("You're not on a team in this game.") });
    await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" });
    expect(await s.call(MILKMAN_RPC.confirm, { pendingId: "id1" })).toEqual({ ok: false, error: "You're not on a team in this game." });
    expect(s.log).toEqual([]);
  });
  test("not linked is a spoken error", async () => {
    const s = setup(undefined, { ok: false, error: "Your account isn't linked to a player yet." });
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" })).toMatchObject({ ok: false });
  });
  test("missing status is rejected", async () => {
    const s = setup();
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { game: "current" })).toMatchObject({ ok: false });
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
    expect(await s.call(MILKMAN_RPC.availabilityPrepare, { status: "out", game: "current" })).toMatchObject({ ok: false, error: "Something went wrong on my end." });
  });
});
