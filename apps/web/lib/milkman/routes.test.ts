import { beforeEach, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { verifyToolToken } from "./toolauth";

// Route-level checks: signed-in only, per-user rate limit, metadata contents.
let session: { userId: string; email: string; role: null } | null = null;
let player: { id: string; first_name: string; last_name: string } | null = null;
let settings: Record<string, string> | null = null;

mock.module("@/lib/auth", () => ({ getAuthSession: async () => session }));
mock.module("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: table === "milkman_settings" ? settings : player }),
        }),
      }),
    }),
  }),
}));

const { POST: tokenPost } = await import("@/app/api/milkman/token/route");
const { POST: toolsPost } = await import("@/app/api/milkman/tools/[tool]/route");
const { milkmanLimiter } = await import("./limit");

const req = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) => new NextRequest(url, { method: "POST", ...init });
const tokenReq = () => req("https://site.test/api/milkman/token");

function decodeJwt(jwt: string) {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_MILKMAN = "1";
  process.env.LIVEKIT_URL = "wss://lk.test";
  process.env.LIVEKIT_API_KEY = "key";
  process.env.LIVEKIT_API_SECRET = "secret";
  delete process.env.MILKMAN_TOOLS_SECRET;
  delete process.env.LIVEKIT_AGENT_DEPLOYMENT_TARGET;
  session = { userId: "11111111-1111-1111-1111-111111111111", email: "a@b.c", role: null };
  player = { id: "p1", first_name: "Doug", last_name: "Morand" };
  settings = null;
  (milkmanLimiter as unknown as { hits: Map<string, number[]> }).hits.clear();
});

describe("POST /api/milkman/token", () => {
  test("404 when the flag is off", async () => {
    process.env.NEXT_PUBLIC_MILKMAN = "0";
    expect((await tokenPost(tokenReq())).status).toBe(404);
  });
  test("401 without a Supabase session", async () => {
    session = null;
    const res = await tokenPost(tokenReq());
    expect(res.status).toBe(401);
    expect(await res.json()).not.toHaveProperty("token");
  });
  test("mints a token that dispatches `milkman` with user and linked player metadata", async () => {
    const res = await tokenPost(tokenReq());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; serverUrl: string; roomName: string };
    expect(body.serverUrl).toBe("wss://lk.test");
    expect(body.roomName).toMatch(/^milkman-[0-9a-f-]{36}$/);
    const jwt = decodeJwt(body.token);
    expect(jwt.video).toMatchObject({ room: body.roomName, roomJoin: true, canPublishData: true });
    expect(jwt.exp - jwt.nbf).toBeLessThanOrEqual(120); // 2 minute token
    const dispatch = jwt.roomConfig.agents[0];
    expect(dispatch.agentName).toBe("milkman");
    const meta = JSON.parse(dispatch.metadata);
    expect(meta).toMatchObject({
      userId: session!.userId,
      playerId: "p1",
      playerName: "Doug Morand",
      toolsUrl: "https://site.test/api/milkman/tools",
    });
    // The pass verifies and carries the same identity.
    expect(verifyToolToken(meta.toolPass, "secret")).toMatchObject({ uid: session!.userId, pid: "p1" });
    expect(dispatch.deployment ?? "").toBe("");
    // No saved settings: env / code defaults travel with the dispatch.
    expect(meta.models).toEqual({
      stt: "deepgram/nova-3",
      sttLanguage: "en",
      llm: "google/gemma-4-31b-it",
      tts: "fishaudio/s2.1-pro",
      ttsVoice: "536d3a5e000945adb7038665781a4aca",
    });
  });
  test("puts saved allowlisted models in dispatch metadata and drops unknown ones", async () => {
    settings = { stt_model: "cartesia/ink-whisper", llm_model: "not-a-real-model", tts_model: "fishaudio/s3-pro" };
    const body = (await (await tokenPost(tokenReq())).json()) as { token: string };
    const meta = JSON.parse(decodeJwt(body.token).roomConfig.agents[0].metadata);
    expect(meta.models.stt).toBe("cartesia/ink-whisper");
    expect(meta.models.llm).toBe("google/gemma-4-31b-it"); // unknown dropped
    expect(meta.models.tts).toBe("fishaudio/s3-pro");
  });
  test("passes deployment on the dispatch when LIVEKIT_AGENT_DEPLOYMENT_TARGET is set", async () => {
    process.env.LIVEKIT_AGENT_DEPLOYMENT_TARGET = "staging";
    const body = (await (await tokenPost(tokenReq())).json()) as { token: string };
    const dispatch = decodeJwt(body.token).roomConfig.agents[0];
    expect(dispatch.deployment).toBe("staging");
  });
  test("still works for a user with no linked player (null ids in metadata)", async () => {
    player = null;
    const body = (await (await tokenPost(tokenReq())).json()) as { token: string };
    const meta = JSON.parse(decodeJwt(body.token).roomConfig.agents[0].metadata);
    expect(meta).toMatchObject({ playerId: null, playerName: null });
    expect(meta.userId).toBe(session!.userId);
  });
  test("rate limits per user id, not per IP", async () => {
    for (let i = 0; i < 5; i++) expect((await tokenPost(tokenReq())).status).toBe(200);
    const blocked = await tokenPost(tokenReq());
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    session = { userId: "22222222-2222-2222-2222-222222222222", email: "x@y.z", role: null };
    expect((await tokenPost(tokenReq())).status).toBe(200); // another user, same IP
  });
});

describe("POST /api/milkman/tools/[tool]", () => {
  const call = (tool: string, headers: Record<string, string> = {}) =>
    toolsPost(req(`https://site.test/api/milkman/tools/${tool}`, { headers, body: "{}" }), {
      params: Promise.resolve({ tool }),
    });
  test("401 without a valid pass", async () => {
    expect((await call("standings")).status).toBe(401);
    expect((await call("standings", { authorization: "Bearer nope" })).status).toBe(401);
  });
  test("404 for an unknown tool even with a valid pass", async () => {
    const { signToolToken } = await import("./toolauth");
    const pass = signToolToken({ uid: "u", pid: null, exp: Math.floor(Date.now() / 1000) + 60 }, "secret");
    expect((await call("delete_everything", { authorization: `Bearer ${pass}` })).status).toBe(404);
  });
});
