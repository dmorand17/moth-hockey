// Supabase-backed Repo for the Milkman tools. Read-only, and uses the same
// publishable (anon) key and RLS as the public pages. No service-role key.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getStandings } from "@/lib/queries";
import type { GameRow, Repo } from "./tools";
import type { SkaterLine, StatEvent, StatRoster } from "./stats";

type Db = SupabaseClient<Database>;
const PAGE = 1000;

export function createSupabaseRepo(db: Db): Repo {
  return {
    async seasons() {
      const { data, error } = await db.from("seasons").select("id, name, is_current, start_date");
      if (error) throw error;
      return data ?? [];
    },
    async teams(seasonId) {
      const { data, error } = await db.from("teams").select("id, name, slug").eq("season_id", seasonId);
      if (error) throw error;
      return data ?? [];
    },
    async games(seasonId) {
      const { data, error } = await db
        .from("games")
        .select(
          "id, scheduled_at, status, kind, playoff_round, location, home_team_id, away_team_id, home_score, away_score, decided_in",
        )
        .eq("season_id", seasonId);
      if (error) throw error;
      return (data ?? []) as unknown as GameRow[];
    },
    async roster(seasonId) {
      const { data, error } = await db
        .from("team_players")
        .select("player_id, team_id, team:team_id(name, slug), player:player_id(id, first_name, last_name)")
        .eq("season_id", seasonId);
      if (error) throw error;
      return (data ?? []) as unknown as StatRoster[];
    },
    async events(seasonId) {
      const { data: games, error: gErr } = await db
        .from("games")
        .select("id")
        .eq("season_id", seasonId)
        .eq("status", "final");
      if (gErr) throw gErr;
      const ids = (games ?? []).map((g) => g.id);
      if (ids.length === 0) return [];
      const out: StatEvent[] = [];
      // Page past PostgREST's 1000-row cap.
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from("game_events")
          .select("type, team_id, player_id, assist1_player_id, assist2_player_id")
          .in("game_id", ids)
          .in("type", ["goal", "penalty"])
          .order("created_at")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        out.push(...((data ?? []) as StatEvent[]));
        if ((data ?? []).length < PAGE) break;
      }
      return out;
    },
    async seasonSkaterStats(seasonId) {
      const { data, error } = await db
        .from("season_player_stats")
        .select("position, goals, assists, penalties, player:player_id(id, first_name, last_name), team:team_id(name)")
        .eq("season_id", seasonId);
      if (error) throw error;
      const rows = (data ?? []) as unknown as {
        position: string;
        goals: number;
        assists: number;
        penalties: number;
        player: { id: string; first_name: string; last_name: string } | null;
        team: { name: string } | null;
      }[];
      return rows
        .filter((r) => r.player && r.position !== "goalie")
        .map<SkaterLine>((r) => ({
          player_id: r.player!.id,
          name: `${r.player!.first_name} ${r.player!.last_name}`,
          team: r.team?.name ?? null,
          goals: r.goals,
          assists: r.assists,
          points: r.goals + r.assists,
          penalties: r.penalties,
        }));
    },
    async standings(seasonId) {
      return getStandings(seasonId);
    },
  };
}
