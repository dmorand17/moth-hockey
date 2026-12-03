import { NextResponse, type NextRequest } from "next/server";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { getSessionIfRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VOICE_TOKEN_TTL, voiceServerConfig } from "@/lib/voice/config";
import { roomNameForGame, scorekeeperIdentity } from "@/lib/voice/protocol";

// Mints a LiveKit token for the voice scorekeeper: one room per game, and the
// token explicitly dispatches the voice agent into it.
// https://docs.livekit.io/agents/server/agent-dispatch/#dispatch-on-participant-connection
export async function POST(request: NextRequest) {
  const cfg = voiceServerConfig();
  if (!cfg) return NextResponse.json({ error: "Voice scorekeeping is not enabled." }, { status: 404 });

  const session = await getSessionIfRole(["admin", "scorekeeper"]);
  if (!session) return NextResponse.json({ error: "Scorekeepers only." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { gameId?: unknown };
  const gameId = typeof body.gameId === "string" ? body.gameId : "";
  if (!/^[0-9a-f-]{36}$/i.test(gameId)) return NextResponse.json({ error: "Bad game id." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { data: game } = await supabase.from("games").select("status").eq("id", gameId).single();
  if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  if (game.status !== "live") return NextResponse.json({ error: "Voice works on live games only." }, { status: 409 });

  const roomName = roomNameForGame(gameId);
  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: scorekeeperIdentity(session.userId),
    name: session.email,
    ttl: VOICE_TOKEN_TTL,
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  at.roomConfig = new RoomConfiguration({
    agents: [
      new RoomAgentDispatch({
        agentName: cfg.agentName,
        metadata: JSON.stringify({ gameId, userId: session.userId }),
        ...(cfg.deployment ? { deployment: cfg.deployment } : {}),
      }),
    ],
  });

  return NextResponse.json({ serverUrl: cfg.url, token: await at.toJwt(), roomName });
}
