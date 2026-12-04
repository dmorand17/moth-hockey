// The Milkman's read-only tools. Every tool takes a Repo (the Supabase-backed
// one in repo.ts, or a fake in tests) and returns a speakable summary plus
// structured data. Nothing here writes. Names are resolved fuzzily in code
// (see resolve.ts); times are spoken in America/New_York (see speak.ts).
import { resolvePlayer, resolveName, resolveTeam, type PlayerLite, type TeamLite } from "./resolve";
import { joinList, plural, speakWhen } from "./speak";
import { aggregateSkaters, leaders, parseStat, tiedWithNext, type SkaterLine, type Stat, type StatEvent, type StatRoster } from "./stats";
import { leagueDateKey, startOfLeagueDay } from "@/lib/timezone";

export type SeasonRow = { id: string; name: string; is_current: boolean; start_date: string };
export type GameRow = {
  id: string;
  scheduled_at: string;
  status: "scheduled" | "live" | "final";
  kind: "regular" | "playoff";
  playoff_round: "sf1" | "sf2" | "final" | null;
  location: string | null;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
  decided_in: "regulation" | "ot" | "shootout" | null;
};
export type StandingLine = { team_id: string; name: string; gp: number; w: number; l: number; otl: number; pts: number };

export interface Repo {
  seasons(): Promise<SeasonRow[]>;
  teams(seasonId: string): Promise<TeamLite[]>;
  games(seasonId: string): Promise<GameRow[]>;
  roster(seasonId: string): Promise<StatRoster[]>;
  /** Goal and penalty events from final games of the season. */
  events(seasonId: string): Promise<StatEvent[]>;
  /** Pre-aggregated skater totals (past seasons with no game events). */
  seasonSkaterStats(seasonId: string): Promise<SkaterLine[]>;
  standings(seasonId: string): Promise<StandingLine[]>;
}

export const TOOL_NAMES = [
  "next_game",
  "schedule",
  "standings",
  "stat_leaders",
  "player_stats",
  "team_roster",
  "last_result",
  "current_season",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export type ToolArgs = {
  team?: string;
  player?: string;
  season?: string;
  range?: string;
  stat?: string;
  limit?: number;
};
export type Viewer = { playerId: string | null };

export type ToolResult =
  | { ok: true; summary: string; data?: unknown }
  /** `ask` is spoken as a question; the agent should relay it and wait. */
  | { ok: false; ask: string }
  | { ok: false; error: string };

const ask = (q: string): ToolResult => ({ ok: false, ask: q });
const done = (summary: string, data?: unknown): ToolResult => ({ ok: true, summary, data });

type Ctx = { repo: Repo; viewer: Viewer; now: Date };

async function pickSeason(ctx: Ctx, query?: string): Promise<SeasonRow | ToolResult> {
  const seasons = await ctx.repo.seasons();
  if (seasons.length === 0) return done("There are no seasons set up yet.");
  if (query?.trim()) {
    const r = resolveName(query, seasons.map((s) => ({ ...s, names: [s.name] })));
    if (r.status === "match") return r.item;
    if (r.status === "ambiguous") return ask(`Which season: ${joinList(r.items.map((s) => s.name))}?`);
    return ask(`I couldn't find a season called ${query}. Which season do you mean?`);
  }
  const sorted = [...seasons].sort((a, b) => b.start_date.localeCompare(a.start_date));
  return seasons.find((s) => s.is_current) ?? sorted[0];
}
const isResult = (v: SeasonRow | ToolResult): v is ToolResult => "ok" in v;

type Subject = { team: TeamLite; player: PlayerLite | null; isViewer: boolean };

// Who the question is about: an explicit team or player, else the signed-in
// user's linked player.
async function pickSubject(ctx: Ctx, args: ToolArgs, season: SeasonRow, need: "team" | "player"): Promise<Subject | ToolResult> {
  const [teams, roster] = await Promise.all([ctx.repo.teams(season.id), ctx.repo.roster(season.id)]);
  const players = roster.filter((r) => r.player).map((r) => r.player!) as PlayerLite[];
  const rosterOf = (pid: string) => roster.find((r) => r.player_id === pid);
  const teamById = (id: string) => teams.find((t) => t.id === id);

  if (args.player?.trim()) {
    const unique = [...new Map(players.map((p) => [p.id, p])).values()];
    const r = resolvePlayer(args.player, unique);
    if (r.status === "ambiguous") {
      return ask(`Which player: ${joinList(r.items.map((p) => `${p.first_name} ${p.last_name}`))}?`);
    }
    if (r.status === "none") return ask(`I couldn't find a player called ${args.player} in ${season.name}. Can you say the name again?`);
    const spot = rosterOf(r.item.id);
    const team = spot && teamById(spot.team_id);
    if (!team) return ask(`I couldn't tell which team ${args.player} plays for. Which team do you mean?`);
    return { team, player: r.item, isViewer: false };
  }
  if (args.team?.trim()) {
    const r = resolveTeam(args.team, teams);
    if (r.status === "ambiguous") return ask(`Which team: ${joinList(r.items.map((t) => t.name))}?`);
    if (r.status === "none") return ask(`I couldn't find a team called ${args.team}. The teams are ${joinList(teams.map((t) => t.name))}. Which one?`);
    return { team: r.item, player: null, isViewer: false };
  }
  if (ctx.viewer.playerId) {
    const spot = rosterOf(ctx.viewer.playerId);
    const team = spot && teamById(spot.team_id);
    if (spot?.player && team) return { team, player: spot.player, isViewer: true };
    return ask(`I don't see you on a ${season.name} roster. Which team or player do you mean?`);
  }
  return ask(
    need === "player"
      ? "I don't have you linked to a player. Which player do you mean?"
      : "I don't have you linked to a player. Which team or player do you mean?",
  );
}
const isSubject = (v: Subject | ToolResult): v is Subject => "team" in v;

const teamName = (teams: TeamLite[], id: string) => teams.find((t) => t.id === id)?.name ?? "a team";
const roundLabel = (g: Pick<GameRow, "kind" | "playoff_round">) =>
  g.kind !== "playoff" ? "" : g.playoff_round === "final" ? "the final" : g.playoff_round ? "a semifinal" : "a playoff game";

// ---- schedule windows (league-local days) ----

const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export type RangeWindow = { fromISO: string; toISO: string | null; label: string };

/** Window for a spoken range ("today", "this week", "next week", ...). */
export function rangeWindow(range: string | undefined, now: Date): RangeWindow {
  const r = (range ?? "").toLowerCase();
  const today = leagueDateKey(now.toISOString());
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  const daysToSunday = (7 - dow) % 7;
  const nowISO = now.toISOString();
  if (/tomorrow/.test(r)) return { fromISO: startOfLeagueDay(addDays(today, 1)), toISO: startOfLeagueDay(addDays(today, 2)), label: "tomorrow" };
  if (/today|tonight/.test(r)) return { fromISO: startOfLeagueDay(today), toISO: startOfLeagueDay(addDays(today, 1)), label: "today" };
  if (/next\s+week/.test(r)) {
    const monday = addDays(today, daysToSunday + 1);
    return { fromISO: startOfLeagueDay(monday), toISO: startOfLeagueDay(addDays(monday, 7)), label: "next week" };
  }
  if (/this\s+week|week/.test(r)) {
    return { fromISO: nowISO, toISO: startOfLeagueDay(addDays(today, daysToSunday + 1)), label: "this week" };
  }
  if (/month/.test(r)) return { fromISO: nowISO, toISO: startOfLeagueDay(addDays(today, 30)), label: "in the next 30 days" };
  return { fromISO: nowISO, toISO: null, label: "the rest of the season" };
}

// ---- tools ----

async function currentSeasonTool(ctx: Ctx): Promise<ToolResult> {
  const seasons = await ctx.repo.seasons();
  const current = seasons.find((s) => s.is_current);
  if (current) return done(`The current season is ${current.name}.`, { season: current.name });
  const last = [...seasons].sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  return done(last ? `There's no active season right now. The most recent was ${last.name}.` : "There are no seasons set up yet.");
}

async function nextGameTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx);
  if (isResult(season)) return season;
  const subject = await pickSubject(ctx, args, season, "team");
  if (!isSubject(subject)) return subject;
  const [games, teams] = await Promise.all([ctx.repo.games(season.id), ctx.repo.teams(season.id)]);
  const mine = games.filter((g) => g.home_team_id === subject.team.id || g.away_team_id === subject.team.id);
  const who = subject.isViewer ? "Your team, " + subject.team.name + "," : subject.team.name;
  const live = mine.find((g) => g.status === "live");
  const describe = (g: GameRow) => {
    const home = g.home_team_id === subject.team.id;
    const opp = teamName(teams, home ? g.away_team_id : g.home_team_id);
    return { opp, home };
  };
  if (live) {
    const { opp } = describe(live);
    return done(`${who} is playing ${opp} right now.`, { gameId: live.id });
  }
  const upcoming = mine
    .filter((g) => g.status === "scheduled" && new Date(g.scheduled_at).getTime() >= ctx.now.getTime() - 60 * 60_000)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  if (!upcoming) return done(`${who} has no more games scheduled this season.`);
  const { opp, home } = describe(upcoming);
  const round = roundLabel(upcoming);
  const where = upcoming.location ? ` at ${upcoming.location}` : "";
  return done(
    `${who} plays ${opp} ${speakWhen(upcoming.scheduled_at, ctx.now)}${where}${round ? `, ${round}` : ""}. ${home ? "Home" : "Away"} game.`,
    { gameId: upcoming.id, scheduled_at: upcoming.scheduled_at },
  );
}

async function scheduleTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx, args.season);
  if (isResult(season)) return season;
  const subject = await pickSubject(ctx, args, season, "team");
  if (!isSubject(subject)) return subject;
  const [games, teams] = await Promise.all([ctx.repo.games(season.id), ctx.repo.teams(season.id)]);
  const win = rangeWindow(args.range, ctx.now);
  const inRange = games
    .filter((g) => g.home_team_id === subject.team.id || g.away_team_id === subject.team.id)
    .filter((g) => g.status !== "final")
    .filter((g) => g.scheduled_at >= win.fromISO && (!win.toISO || g.scheduled_at < win.toISO))
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  if (inRange.length === 0) return done(`${subject.team.name} has no games ${win.label}.`);
  const shown = inRange.slice(0, 5);
  const parts = shown.map((g) => {
    const opp = teamName(teams, g.home_team_id === subject.team.id ? g.away_team_id : g.home_team_id);
    return `${opp} ${speakWhen(g.scheduled_at, ctx.now)}`;
  });
  const more = inRange.length > shown.length ? `, plus ${inRange.length - shown.length} more` : "";
  const lead =
    win.toISO === null
      ? `${subject.team.name} plays ${joinList(parts)}${more}.`
      : `${subject.team.name} has ${plural(inRange.length, "game")} ${win.label}: ${joinList(parts)}${more}.`;
  return done(lead, { count: inRange.length });
}

async function standingsTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx, args.season);
  if (isResult(season)) return season;
  const rows = await ctx.repo.standings(season.id);
  if (rows.length === 0 || rows.every((r) => r.gp === 0)) return done(`No games have been played in ${season.name} yet, so there are no standings.`);
  const top = rows.slice(0, 4);
  const [first, ...rest] = top;
  const record = (r: StandingLine) => `${r.w}-${r.l}${r.otl ? `-${r.otl}` : ""}`;
  const lead = `${first.name} leads ${season.name} with ${plural(first.pts, "point")} (${record(first)})`;
  const tail = rest.map((r) => `${r.name} with ${r.pts}`);
  return done(`${lead}${tail.length ? `, followed by ${joinList(tail)}` : ""}.`, { standings: rows });
}

const STAT_WORD: Record<Stat, string> = { goals: "goals", assists: "assists", points: "points", penalties: "penalties" };

async function skaterLines(ctx: Ctx, season: SeasonRow): Promise<SkaterLine[]> {
  if (season.is_current) {
    const [events, roster] = await Promise.all([ctx.repo.events(season.id), ctx.repo.roster(season.id)]);
    return aggregateSkaters(events, roster);
  }
  return ctx.repo.seasonSkaterStats(season.id);
}

async function statLeadersTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const stat = parseStat(args.stat) ?? "points";
  const season = await pickSeason(ctx, args.season);
  if (isResult(season)) return season;
  const all = await skaterLines(ctx, season);
  const top = leaders(all, stat, args.limit ?? 3);
  if (top.length === 0) return done(`Nobody has any ${STAT_WORD[stat]} in ${season.name} yet.`);
  const parts = top.map((l) => `${l.name}${l.team ? ` of ${l.team}` : ""} with ${l[stat]}`);
  const tie = tiedWithNext(top, all, stat) ? " There's a tie at the cutoff." : "";
  const first = top[0];
  const head = top.length === 1 ? `${first.name} leads ${season.name} in ${STAT_WORD[stat]}${first.team ? ` for ${first.team}` : ""} with ${first[stat]}.` : `${season.name} ${STAT_WORD[stat]} leaders: ${joinList(parts)}.`;
  return done(`${head}${tie}`, { stat, leaders: top });
}

async function playerStatsTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx, args.season);
  if (isResult(season)) return season;
  const subject = await pickSubject(ctx, args, season, "player");
  if (!isSubject(subject)) return subject;
  if (!subject.player) return ask("Which player do you mean?");
  const lines = await skaterLines(ctx, season);
  const line = lines.find((l) => l.player_id === subject.player!.id);
  const name = subject.isViewer ? "You have" : `${subject.player.first_name} ${subject.player.last_name} has`;
  if (!line) return done(`${name} no goals, assists or penalties in ${season.name} so far.`);
  return done(
    `${name} ${plural(line.goals, "goal")}, ${plural(line.assists, "assist")}, and ${plural(line.points, "point")}, with ${plural(line.penalties, "penalty", "penalties")} in ${season.name}.`,
    { line },
  );
}

async function teamRosterTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx, args.season);
  if (isResult(season)) return season;
  const subject = await pickSubject(ctx, { team: args.team, player: undefined }, season, "team");
  if (!isSubject(subject)) return subject;
  const roster = await ctx.repo.roster(season.id);
  const names = roster
    .filter((r) => r.team_id === subject.team.id && r.player)
    .map((r) => `${r.player!.first_name} ${r.player!.last_name}`)
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) return done(`${subject.team.name} has no players on the roster yet.`);
  const shown = names.slice(0, 12);
  const more = names.length > shown.length ? `, and ${names.length - shown.length} more` : "";
  return done(`${subject.team.name} has ${plural(names.length, "player")}: ${shown.join(", ")}${more}.`, { players: names });
}

async function lastResultTool(ctx: Ctx, args: ToolArgs): Promise<ToolResult> {
  const season = await pickSeason(ctx);
  if (isResult(season)) return season;
  const subject = await pickSubject(ctx, args, season, "team");
  if (!isSubject(subject)) return subject;
  const [games, teams] = await Promise.all([ctx.repo.games(season.id), ctx.repo.teams(season.id)]);
  const last = games
    .filter((g) => g.status === "final" && (g.home_team_id === subject.team.id || g.away_team_id === subject.team.id))
    .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at))[0];
  const who = subject.isViewer ? `Your team, ${subject.team.name},` : subject.team.name;
  if (!last) return done(`${who} hasn't played a game yet this season.`);
  const home = last.home_team_id === subject.team.id;
  const mine = home ? last.home_score : last.away_score;
  const theirs = home ? last.away_score : last.home_score;
  const opp = teamName(teams, home ? last.away_team_id : last.home_team_id);
  const how = last.decided_in === "ot" ? " in overtime" : last.decided_in === "shootout" ? " in a shootout" : "";
  const verb = mine > theirs ? "beat" : mine < theirs ? "lost to" : "tied";
  const score = mine >= theirs ? `${mine} to ${theirs}` : `${theirs} to ${mine}`;
  return done(`${who} ${verb} ${opp} ${score}${how} ${speakWhen(last.scheduled_at, ctx.now)}.`, { gameId: last.id });
}

export async function runTool(name: string, args: ToolArgs, viewer: Viewer, repo: Repo, now: Date = new Date()): Promise<ToolResult> {
  const ctx: Ctx = { repo, viewer, now };
  switch (name as ToolName) {
    case "current_season": return currentSeasonTool(ctx);
    case "next_game": return nextGameTool(ctx, args);
    case "schedule": return scheduleTool(ctx, args);
    case "standings": return standingsTool(ctx, args);
    case "stat_leaders": return statLeadersTool(ctx, args);
    case "player_stats": return playerStatsTool(ctx, args);
    case "team_roster": return teamRosterTool(ctx, args);
    case "last_result": return lastResultTool(ctx, args);
    default: return { ok: false, error: `Unknown tool ${name}.` };
  }
}

const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : undefined) || undefined;

/** Trims and bounds whatever the LLM sent before it reaches a query. */
export function sanitizeArgs(raw: unknown): ToolArgs {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const limit = typeof o.limit === "number" && Number.isFinite(o.limit) ? Math.min(Math.max(Math.floor(o.limit), 1), 10) : undefined;
  return {
    team: text(o.team),
    player: text(o.player),
    season: text(o.season),
    range: text(o.range),
    stat: text(o.stat),
    limit,
  };
}

