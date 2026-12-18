import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VOICE_TOOLS, isVoiceTool, rpcMethod, roomNameForGame, scorekeeperIdentity } from "./protocol";
import { voiceServerConfig } from "./config";

// The scorekeeper agent's Python source, read to keep the two sides in step.
const AGENT_SRC = join(import.meta.dir, "../../../agents/scorekeeper/src/moth_agent");

describe("voice protocol", () => {
  test("agent tools and app RPC handlers use the same names", () => {
    const src = readFileSync(join(AGENT_SRC, "tools.py"), "utf8");
    const agentTools = [...src.matchAll(/@function_tool\(name="([a-z_]+)"\)/g)].map((m) => m[1]);
    expect(agentTools.sort()).toEqual([...VOICE_TOOLS].sort());
    expect(src).toContain('RPC_PREFIX = "moth."');
  });

  test("names", () => {
    expect(rpcMethod("record_goal")).toBe("moth.record_goal");
    expect(roomNameForGame("abc", "s1")).toBe("moth-game-abc-s1");
    expect(scorekeeperIdentity("u1")).toBe("scorekeeper-u1");
    expect(isVoiceTool("record_goal")).toBe(true);
    expect(isVoiceTool("finalize_game")).toBe(false);
  });

  test("agent identity prefix matches the token identity", () => {
    const src = readFileSync(join(AGENT_SRC, "config.py"), "utf8");
    expect(src).toContain(`identity_prefix: str = "${scorekeeperIdentity("")}"`);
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
});
