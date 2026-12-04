import { describe, expect, test } from "bun:test";
import { rangeWindow, runTool, sanitizeArgs, type GameRow, type Repo, type SeasonRow } from "./tools";
import { aggregateSkaters, leaders, parseStat, type StatEvent, type StatRoster } from "./stats";

// Wednesday 2026-12-02, 10 AM Eastern.
const now = new Date("2026-12-02T15:00:00Z");

const season: SeasonRow = { id: "s1", name: "Winter 2026", is_current: true, start_date: "2026-11-01" };
const old: SeasonRow = { id: "s0", name: "Fall 2025", is_current: false, start_date: "2025-09-01" };
const teams = [
  { id: "A", name: "Frost Giants", slug: "frost-giants" },
  { id: "B", name: "Yellow", slug: "yellow" },
  { id: "C", name: "Blue Jackets", slug: "blue-jackets" },
];
const P = (id: string, first: string, last: string) => ({ id, first_name: first, last_name: last });
const roster: StatRoster[] = [
  { player_id: "p1", team_id: "A", team: { name: "Frost Giants", slug: "frost-giants" }, player: P("p1", "Doug", "Morand") },
  { player_id: "p2", team_id: "A", team: { name: "Frost Giants", slug: "frost-giants" }, player: P("p2", "Sam", "Lee") },
  { player_id: "p3", team_id: "B", team: { name: "Yellow", slug: "yellow" }, player: P("p3", "Ann", "Ray") },
  { player_id: "p4", team_id: "C", team: { name: "Blue Jackets", slug: "blue-jackets" }, player: P("p4", "Bo", "Gill") },
];
const G = (o: Partial<GameRow> & Pick<GameRow, "id" | "scheduled_at" | "status" | "home_team_id" | "away_team_id">): GameRow => ({
  kind: "regular", playoff_round: null, location: null, home_score: 0, away_score: 0, decided_in: null, ...o,
});
const games: GameRow[] = [
  G({ id: "g1", scheduled_at: "2026-11-25T01:20:00Z", status: "final", home_team_id: "A", away_team_id: "B", home_score: 4, away_score: 2 }),
  G({ id: "g2", scheduled_at: "2026-12-01T01:20:00Z", status: "final", home_team_id: "C", away_team_id: "A", home_score: 3, away_score: 2, decided_in: "ot" }),
  // 8:20 PM Eastern tonight (01:20Z Dec 3)
  G({ id: "g3", scheduled_at: "2026-12-03T01:20:00Z", status: "scheduled", home_team_id: "B", away_team_id: "A", location: "Rink 2" }),
  G({ id: "g4", scheduled_at: "2026-12-10T01:20:00Z", status: "scheduled", home_team_id: "A", away_team_id: "C" }),
  G({ id: "g5", scheduled_at: "2026-12-17T01:20:00Z", status: "scheduled", home_team_id: "C", away_team_id: "B" }),
];
const ev = (type: string, team: string, p: string | null, a1: string | null = null, a2: string | null = null): StatEvent => ({
  type, team_id: team, player_id: p, assist1_player_id: a1, assist2_player_id: a2,
});
const events: StatEvent[] = [
  ev("goal", "A", "p1", "p2"), ev("goal", "A", "p1"), ev("goal", "A", "p2", "p1"),
  ev("goal", "B", "p3"), ev("goal", "C", "p4"),
  ev("penalty", "A", "p2"), ev("penalty", "B", "p3"), ev("penalty", "B", "p3"),
  // p4 subbing for team A: ignored for p4's own stats
  ev("goal", "A", "p4"),
];

function fakeRepo(over: Partial<Repo> = {}): Repo {
  return {
    seasons: async () => [season, old],
    teams: async () => teams,
    games: async () => games,
    roster: async () => roster,
    events: async () => events,
    seasonSkaterStats: async () => [
      { player_id: "x1", name: "Old Timer", team: "Reds", goals: 9, assists: 1, points: 10, penalties: 0 },
    ],
    standings: async () => [
      { team_id: "A", name: "Frost Giants", gp: 2, w: 1, l: 0, otl: 1, pts: 5 },
      { team_id: "C", name: "Blue Jackets", gp: 1, w: 1, l: 0, otl: 0, pts: 3 },
      { team_id: "B", name: "Yellow", gp: 1, w: 0, l: 1, otl: 0, pts: 0 },
    ],
    ...over,
  };
}
const run = (tool: string, args = {}, playerId: string | null = null, repo = fakeRepo()) =>
  runTool(tool, args, { playerId }, repo, now);
const summary = (r: Awaited<ReturnType<typeof run>>) => (r.ok ? r.summary : "ask" in r ? `ASK: ${r.ask}` : `ERR: ${r.error}`);

describe("stats", () => {
  test("aggregates goals, assists, penalties, ignoring subbing credit", () => {
    const lines = aggregateSkaters(events, roster);
    const by = Object.fromEntries(lines.map((l) => [l.player_id, l]));
    expect(by.p1).toMatchObject({ goals: 2, assists: 1, points: 3, penalties: 0 });
    expect(by.p2).toMatchObject({ goals: 1, assists: 1, points: 2, penalties: 1 });
    expect(by.p3).toMatchObject({ goals: 1, penalties: 2 });
    expect(by.p4).toMatchObject({ goals: 1 }); // only the goal for C, not the one for A
  });
  test("leaders sort and tie-break", () => {
    const lines = aggregateSkaters(events, roster);
    expect(leaders(lines, "points", 2).map((l) => l.player_id)).toEqual(["p1", "p2"]);
    expect(leaders(lines, "penalties", 5).map((l) => l.player_id)).toEqual(["p3", "p2"]);
  });
  test("parseStat understands spoken stats", () => {
    expect(parseStat("goals")).toBe("goals");
    expect(parseStat("Penalty minutes")).toBe("penalties");
    expect(parseStat("PIM")).toBe("penalties");
    expect(parseStat("scoring")).toBe("points");
    expect(parseStat("wins")).toBeNull();
  });
});

describe("next_game", () => {
  test("by team, in Eastern time", async () => {
    expect(summary(await run("next_game", { team: "giants" }))).toBe(
      "Frost Giants plays Yellow today at 8:20 PM at Rink 2. Away game.",
    );
  });
  test("uses the signed-in user's linked player", async () => {
    expect(summary(await run("next_game", {}, "p3"))).toBe(
      "Your team, Yellow, plays Frost Giants today at 8:20 PM at Rink 2. Home game.",
    );
  });
  test("by player name", async () => {
    expect(summary(await run("next_game", { player: "Ann Ray" }))).toContain("Yellow plays");
  });
  test("no linked player and no subject asks which team or player", async () => {
    const r = await run("next_game");
    expect(r).toEqual({ ok: false, ask: "I don't have you linked to a player. Which team or player do you mean?" });
  });
  test("a linked player not on this season's roster asks", async () => {
    expect(summary(await run("next_game", {}, "nobody"))).toContain("ASK: I don't see you on a Winter 2026 roster");
  });
  test("ambiguous and unknown teams ask", async () => {
    expect(summary(await run("next_game", { team: "blue jacket" }))).toContain("Blue Jackets");
    expect(summary(await run("next_game", { team: "penguins" }))).toContain("ASK: I couldn't find a team called penguins");
    const dup = fakeRepo({ teams: async () => [...teams, { id: "D", name: "Blue Line", slug: "blue-line" }] });
    expect(summary(await run("next_game", { team: "blue" }, null, dup))).toBe("ASK: Which team: Blue Jackets and Blue Line?");
  });
  test("reports a live game and no remaining games", async () => {
    const live = fakeRepo({ games: async () => games.map((g) => (g.id === "g3" ? { ...g, status: "live" as const } : g)) });
    expect(summary(await run("next_game", { team: "yellow" }, null, live))).toBe("Yellow is playing Frost Giants right now.");
    const none = fakeRepo({ games: async () => games.filter((g) => g.status === "final") });
    expect(summary(await run("next_game", { team: "yellow" }, null, none))).toContain("no more games");
  });
});

describe("schedule", () => {
  test("rest of season lists upcoming games", async () => {
    expect(summary(await run("schedule", { team: "giants" }))).toBe(
      "Frost Giants plays Yellow today at 8:20 PM and Blue Jackets Wednesday, December 9 at 8:20 PM.",
    );
  });
  test("range filters by league-local days", async () => {
    expect(summary(await run("schedule", { team: "giants", range: "tomorrow" }))).toBe("Frost Giants has no games tomorrow.");
    expect(summary(await run("schedule", { team: "giants", range: "next week" }))).toContain("has 1 game next week: Blue Jackets");
    expect(summary(await run("schedule", { team: "giants", range: "today" }))).toContain("has 1 game today: Yellow today at 8:20 PM");
  });
  test("rangeWindow edges are Eastern midnights", () => {
    const w = rangeWindow("tomorrow", now);
    expect(w.fromISO).toBe("2026-12-03T05:00:00.000Z");
    expect(w.toISO).toBe("2026-12-04T05:00:00.000Z");
    expect(rangeWindow("this week", now).toISO).toBe("2026-12-07T05:00:00.000Z"); // Monday 00:00 ET
  });
});

describe("standings, leaders, players, rosters, results", () => {
  test("standings", async () => {
    expect(summary(await run("standings"))).toBe(
      "Frost Giants leads Winter 2026 with 5 points (1-0-1), followed by Blue Jackets with 3 and Yellow with 0.",
    );
    const empty = fakeRepo({ standings: async () => [{ team_id: "A", name: "A", gp: 0, w: 0, l: 0, otl: 0, pts: 0 }] });
    expect(summary(await run("standings", {}, null, empty))).toContain("No games have been played");
  });
  test("stat_leaders for the current season uses events", async () => {
    expect(summary(await run("stat_leaders", { stat: "goals", limit: 2 }))).toBe(
      "Winter 2026 goals leaders: Doug Morand of Frost Giants with 2 and Ann Ray of Yellow with 1. There's a tie at the cutoff.",
    );
    expect(summary(await run("stat_leaders", { stat: "pim", limit: 1 }))).toContain("Ann Ray leads Winter 2026 in penalties for Yellow with 2.");
  });
  test("stat_leaders for a past season uses stored totals, and unknown seasons ask", async () => {
    expect(summary(await run("stat_leaders", { stat: "goals", season: "fall 2025" }))).toContain("Old Timer");
    expect(summary(await run("stat_leaders", { season: "spring 1999" }))).toContain("ASK:");
  });
  test("player_stats by name and for the viewer", async () => {
    expect(summary(await run("player_stats", { player: "doug" }))).toBe(
      "Doug Morand has 2 goals, 1 assist, and 3 points, with 0 penalties in Winter 2026.",
    );
    expect(summary(await run("player_stats", {}, "p1"))).toMatch(/^You have 2 goals/);
    expect(summary(await run("player_stats", { team: "yellow" }))).toBe("ASK: Which player do you mean?");
  });
  test("player_stats asks anonymous-ish users who", async () => {
    expect(summary(await run("player_stats"))).toBe("ASK: I don't have you linked to a player. Which player do you mean?");
  });
  test("team_roster", async () => {
    expect(summary(await run("team_roster", { team: "giants" }))).toBe("Frost Giants has 2 players: Doug Morand, Sam Lee.");
  });
  test("last_result", async () => {
    expect(summary(await run("last_result", { team: "giants" }))).toBe("Frost Giants lost to Blue Jackets 3 to 2 in overtime Monday, November 30 at 8:20 PM.");
    expect(summary(await run("last_result", { team: "yellow" }))).toBe("Yellow lost to Frost Giants 4 to 2 Tuesday, November 24 at 8:20 PM.");
  });
  test("current_season", async () => {
    expect(summary(await run("current_season"))).toBe("The current season is Winter 2026.");
    const none = fakeRepo({ seasons: async () => [{ ...season, is_current: false }, old] });
    expect(summary(await run("current_season", {}, null, none))).toContain("no active season");
  });
  test("unknown tool", async () => {
    expect(await run("drop_table")).toEqual({ ok: false, error: "Unknown tool drop_table." });
  });
});

describe("sanitizeArgs", () => {
  test("keeps only known, bounded fields", () => {
    expect(sanitizeArgs({ team: "  giants ", limit: 99, evil: "x", stat: 5 })).toEqual({
      team: "giants", player: undefined, season: undefined, range: undefined, stat: undefined, limit: 10,
    });
    expect(sanitizeArgs(null).limit).toBeUndefined();
    expect(sanitizeArgs({ team: "x".repeat(500) }).team?.length).toBe(80);
  });
});
