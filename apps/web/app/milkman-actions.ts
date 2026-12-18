"use server";

import { getBoardViewer } from "@/lib/auth";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import { validateBody } from "@/lib/board";
import { getCurrentSeason } from "@/lib/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseBoardPost } from "@/lib/milkman/rpc";
import type { MyGames } from "@/lib/milkman/availability";

// Read-only helpers the Milkman's browser bridge calls as the signed-in user
// (same session and RLS as the rest of the site). The writes themselves reuse
// the existing actions: setAvailability (app/account/actions) and createPost
// (app/post-actions). Nothing here writes.

type TeamRef = { id: string; name: string } | null;
type GameRow = {
  id: string;
  scheduled_at: string;
  location: string | null;
  home_team: TeamRef;
  away_team: TeamRef;
};

/** The viewer's team's upcoming scheduled games this season, with their own in/out answer.
 *  The first row is the same game the Account page shows as "Your next game". */
export async function listMyUpcomingGames(): Promise<MyGames> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false, error: "You're signed out. Sign in again." };

  const { data: player } = await supabase.from("players").select("id").eq("user_id", userData.user.id).maybeSingle();
  if (!player) return { ok: false, error: "Your account isn't linked to a player yet, so I can't change your availability." };

  const season = await getCurrentSeason();
  if (!season) return { ok: false, error: "There's no current season right now." };
  const { data: roster } = await supabase
    .from("team_players")
    .select("team_id")
    .eq("player_id", player.id)
    .eq("season_id", season.id)
    .maybeSingle();
  if (!roster) return { ok: false, error: "You're not on a team this season." };

  const teamId = roster.team_id;
  const select = "id, scheduled_at, location, home_team:home_team_id(id, name), away_team:away_team_id(id, name)";
  const base = () =>
    supabase
      .from("games")
      .select(select)
      .eq("season_id", season.id)
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`);

  const [{ data: upcoming }, { data: live }] = await Promise.all([
    base().eq("status", "scheduled").gte("scheduled_at", new Date().toISOString()).order("scheduled_at", { ascending: true }).limit(8),
    base().eq("status", "live").limit(1),
  ]);
  const rows = (upcoming ?? []) as unknown as GameRow[];
  const opponent = (g: GameRow) => (g.home_team?.id === teamId ? g.away_team?.name : g.home_team?.name) ?? null;

  const { data: answers } = rows.length
    ? await supabase.from("game_availability").select("game_id, status").eq("player_id", player.id).in("game_id", rows.map((g) => g.id))
    : { data: [] as { game_id: string; status: string }[] };
  const mine = new Map<string, "in" | "out">();
  for (const a of answers ?? []) if (a.status === "in" || a.status === "out") mine.set(a.game_id, a.status);

  const liveRow = ((live ?? []) as unknown as GameRow[])[0];
  return {
    ok: true,
    games: rows.map((g) => ({
      id: g.id,
      scheduled_at: g.scheduled_at,
      opponent: opponent(g),
      location: g.location,
      mine: mine.get(g.id) ?? null,
    })),
    live: liveRow ? { opponent: opponent(liveRow) } : null,
  };
}

/** Same gates as createPost (signed in, linked player, 1 to 2000 chars) plus the voice length cap. Writes nothing. */
export async function preflightBoardPost(body: string): Promise<ActionResult> {
  const viewer = await getBoardViewer();
  if (!viewer) return fail("You're signed out. Sign in again.");
  if (!viewer.isLinked) return fail("Only linked players can post to the board.");
  const voice = parseBoardPost(JSON.stringify({ body }));
  if (!voice.ok) return fail(voice.error);
  const valid = validateBody(voice.body);
  if (!valid.ok) return fail(valid.error);
  return ok();
}
