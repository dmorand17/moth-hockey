// Pure stat aggregation for the Milkman (no DB access).
// Same rule as the stats page: points count only for the player's own roster
// team, so goals scored while subbing for another team are left out.

type PlayerRef = { id: string; first_name: string; last_name: string } | null;
type TeamRef = { name: string; slug: string };

export type StatEvent = {
  type: "goal" | "penalty" | string;
  team_id: string;
  player_id: string | null;
  assist1_player_id: string | null;
  assist2_player_id: string | null;
};
export type StatRoster = { player_id: string; team_id: string; team: TeamRef | null; player: PlayerRef };

export type SkaterLine = {
  player_id: string;
  name: string;
  team: string | null;
  goals: number;
  assists: number;
  points: number;
  penalties: number;
};

export type Stat = "goals" | "assists" | "points" | "penalties";

/** Accepts what a person might say: "pim", "penalty minutes", "scoring"... */
export function parseStat(raw: string | undefined | null): Stat | null {
  const s = (raw ?? "").toLowerCase().trim();
  if (!s) return null;
  if (/goal/.test(s)) return "goals";
  if (/assist/.test(s)) return "assists";
  if (/point|scor/.test(s)) return "points";
  if (/pim|penalt|minute/.test(s)) return "penalties";
  return null;
}

export function aggregateSkaters(events: StatEvent[], roster: StatRoster[]): SkaterLine[] {
  const spot = new Map(roster.map((r) => [r.player_id, r]));
  const acc = new Map<string, SkaterLine>();
  const line = (playerId: string | null, teamId: string) => {
    if (!playerId) return null;
    const r = spot.get(playerId);
    if (!r || r.team_id !== teamId || !r.player) return null;
    let l = acc.get(playerId);
    if (!l) {
      l = {
        player_id: playerId,
        name: `${r.player.first_name} ${r.player.last_name}`,
        team: r.team?.name ?? null,
        goals: 0,
        assists: 0,
        points: 0,
        penalties: 0,
      };
      acc.set(playerId, l);
    }
    return l;
  };
  for (const e of events) {
    if (e.type === "goal") {
      const s = line(e.player_id, e.team_id);
      if (s) s.goals++;
      for (const a of [e.assist1_player_id, e.assist2_player_id]) {
        const l = line(a, e.team_id);
        if (l) l.assists++;
      }
    } else if (e.type === "penalty") {
      const l = line(e.player_id, e.team_id);
      if (l) l.penalties++;
    }
  }
  for (const l of acc.values()) l.points = l.goals + l.assists;
  return [...acc.values()];
}

export function leaders(lines: SkaterLine[], stat: Stat, limit: number): SkaterLine[] {
  const n = Math.min(Math.max(Math.floor(limit) || 3, 1), 10);
  const tiebreak: Stat[] = stat === "points" ? ["points", "goals"] : [stat];
  return lines
    .filter((l) => l[stat] > 0)
    .sort(
      (a, b) =>
        tiebreak.reduce((d, k) => d || b[k] - a[k], 0) || a.name.localeCompare(b.name),
    )
    .slice(0, n);
}

/** True when the line that finished `n`th is tied with the next on the stat. */
export function tiedWithNext(sorted: SkaterLine[], all: SkaterLine[], stat: Stat): boolean {
  const last = sorted[sorted.length - 1];
  if (!last) return false;
  return all.filter((l) => l[stat] === last[stat]).length > sorted.filter((l) => l[stat] === last[stat]).length;
}
