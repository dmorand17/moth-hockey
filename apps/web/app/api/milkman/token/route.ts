import { NextResponse, type NextRequest } from "next/server";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { randomUUID } from "node:crypto";
import { getAuthSession } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  MILKMAN_TOKEN_TTL,
  MILKMAN_TOOL_PASS_SECONDS,
  milkmanServerConfig,
  type MilkmanMetadata,
} from "@/lib/milkman/config";
import { milkmanLimiter } from "@/lib/milkman/limit";
import { signToolToken } from "@/lib/milkman/toolauth";
import { loadEffectiveModels } from "@/lib/milkman/settings";

// Mints a short-lived LiveKit token for the Milkman: a random room per
// session, and the token dispatches the `milkman` agent into it. Signed-in
// users only (401 otherwise), rate limited per user id.
// https://docs.livekit.io/agents/server/agent-dispatch/#dispatch-on-participant-connection
export async function POST(request: NextRequest) {
  const cfg = milkmanServerConfig();
  if (!cfg) return NextResponse.json({ error: "The Milkman is not enabled." }, { status: 404 });

  const session = await getAuthSession();
  if (!session) return NextResponse.json({ error: "Sign in to ask the Milkman." }, { status: 401 });

  const limit = milkmanLimiter.take(session.userId);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "You've asked the Milkman a lot. Try again in a bit." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const supabase = await createSupabaseServerClient();
  const [{ data: player }, models] = await Promise.all([
    supabase
      .from("players")
      .select("id, first_name, last_name")
      .eq("user_id", session.userId)
      .maybeSingle(),
    loadEffectiveModels(supabase),
  ]);

  const roomName = `milkman-${randomUUID()}`;
  const toolPass = signToolToken(
    { uid: session.userId, pid: player?.id ?? null, exp: Math.floor(Date.now() / 1000) + MILKMAN_TOOL_PASS_SECONDS },
    cfg.toolsSecret,
  );
  const metadata: MilkmanMetadata = {
    userId: session.userId,
    playerId: player?.id ?? null,
    playerName: player ? `${player.first_name} ${player.last_name}` : null,
    canScore: session.role === "admin" || session.role === "scorekeeper",
    toolPass,
    toolsUrl: `${process.env.MILKMAN_TOOLS_URL || request.nextUrl.origin}/api/milkman/tools`,
    models,
  };

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: `fan-${session.userId}-${randomUUID().slice(0, 8)}`,
    ttl: MILKMAN_TOKEN_TTL,
  });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true,
    // RPC replies from the tab travel as data packets, so this must be on. The agent
    // can only call the fixed methods the tab registers (see lib/milkman/rpc.ts).
    canPublishData: true,
  });
  at.roomConfig = new RoomConfiguration({
    // Room closes shortly after the person leaves, and only person + agent fit.
    emptyTimeout: 20,
    departureTimeout: 5,
    maxParticipants: 2,
    agents: [
      new RoomAgentDispatch({
        agentName: cfg.agentName,
        metadata: JSON.stringify(metadata),
        ...(cfg.deployment ? { deployment: cfg.deployment } : {}),
      }),
    ],
  });

  return NextResponse.json(
    // playerId: the tab finds "me" on the check-in list with it.
    { serverUrl: cfg.url, token: await at.toJwt(), roomName, playerId: player?.id ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
