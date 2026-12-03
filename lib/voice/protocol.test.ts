import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VOICE_TOOLS, isVoiceTool, rpcMethod, roomNameForGame, scorekeeperIdentity } from "./protocol";
import { voiceServerConfig } from "./config";

describe("voice protocol", () => {
  test("agent tools and app RPC handlers use the same names", () => {
    const src = readFileSync(join(import.meta.dir, "../../agent/src/tools.ts"), "utf8");
    const agentTools = [...src.matchAll(/name: '([a-z_]+)'/g)].map((m) => m[1]);
    expect(agentTools).toEqual([...VOICE_TOOLS]);
    expect(src).toContain("RPC_PREFIX = 'moth.'");
  });

  test("names", () => {
    expect(rpcMethod("record_goal")).toBe("moth.record_goal");
    expect(roomNameForGame("abc")).toBe("moth-game-abc");
    expect(scorekeeperIdentity("u1")).toBe("scorekeeper-u1");
    expect(isVoiceTool("record_goal")).toBe(true);
    expect(isVoiceTool("finalize_game")).toBe(false);
  });

  test("agent identity prefix matches the token identity", () => {
    const src = readFileSync(join(import.meta.dir, "../../agent/src/config.ts"), "utf8");
    expect(src).toContain(`identityPrefix: '${scorekeeperIdentity("")}'`);
  });
});

describe("voiceServerConfig", () => {
  const full = {
    NEXT_PUBLIC_VOICE_SCOREKEEPER: "1",
    LIVEKIT_URL: "wss://x.livekit.cloud",
    LIVEKIT_API_KEY: "k",
    LIVEKIT_API_SECRET: "s",
  };
  test("off unless the flag and all LiveKit vars are set", () => {
    expect(voiceServerConfig({})).toBeNull();
    expect(voiceServerConfig({ ...full, NEXT_PUBLIC_VOICE_SCOREKEEPER: "0" })).toBeNull();
    expect(voiceServerConfig({ ...full, LIVEKIT_API_SECRET: undefined })).toBeNull();
  });
  test("defaults the agent name", () => {
    expect(voiceServerConfig(full)?.agentName).toBe("moth-scorekeeper");
    expect(voiceServerConfig({ ...full, LIVEKIT_AGENT_NAME: "x" })?.agentName).toBe("x");
  });
  test("omits deployment unless LIVEKIT_AGENT_DEPLOYMENT_TARGET is set", () => {
    expect(voiceServerConfig(full)?.deployment).toBeUndefined();
    expect(voiceServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "" })?.deployment).toBeUndefined();
    expect(voiceServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "   " })?.deployment).toBeUndefined();
    expect(voiceServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "staging" })?.deployment).toBe("staging");
  });
});
