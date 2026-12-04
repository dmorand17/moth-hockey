import { describe, expect, test } from "bun:test";
import { milkmanServerConfig } from "./config";

const full = { NEXT_PUBLIC_MILKMAN: "1", LIVEKIT_URL: "wss://x", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" };

describe("milkmanServerConfig", () => {
  test("off unless the flag is 1", () => {
    expect(milkmanServerConfig({ ...full, NEXT_PUBLIC_MILKMAN: undefined })).toBeNull();
    expect(milkmanServerConfig({ ...full, NEXT_PUBLIC_MILKMAN: "0" })).toBeNull();
  });
  test("off without LiveKit credentials", () => {
    expect(milkmanServerConfig({ NEXT_PUBLIC_MILKMAN: "1" })).toBeNull();
  });
  test("defaults the agent name and tool secret", () => {
    expect(milkmanServerConfig(full)).toMatchObject({ agentName: "milkman", toolsSecret: "s" });
    expect(milkmanServerConfig({ ...full, MILKMAN_TOOLS_SECRET: "t", MILKMAN_AGENT_NAME: "m2" })).toMatchObject({
      agentName: "m2",
      toolsSecret: "t",
    });
  });
  test("uses its own LiveKit project when MILKMAN_LIVEKIT_* are set", () => {
    const own = { MILKMAN_LIVEKIT_URL: "wss://m", MILKMAN_LIVEKIT_API_KEY: "mk", MILKMAN_LIVEKIT_API_SECRET: "ms" };
    expect(milkmanServerConfig({ ...full, ...own })).toMatchObject({
      url: "wss://m",
      apiKey: "mk",
      apiSecret: "ms",
      toolsSecret: "ms",
    });
    // Works without the shared LIVEKIT_* vars too.
    expect(milkmanServerConfig({ NEXT_PUBLIC_MILKMAN: "1", ...own })?.url).toBe("wss://m");
  });
  test("falls back to LIVEKIT_* when no MILKMAN_LIVEKIT_* is set", () => {
    expect(milkmanServerConfig(full)).toMatchObject({ url: "wss://x", apiKey: "k", apiSecret: "s" });
  });
  test("off when MILKMAN_LIVEKIT_* is only partly set, rather than mixing projects", () => {
    expect(milkmanServerConfig({ ...full, MILKMAN_LIVEKIT_URL: "wss://m" })).toBeNull();
    expect(milkmanServerConfig({ ...full, MILKMAN_LIVEKIT_URL: "wss://m", MILKMAN_LIVEKIT_API_KEY: "mk" })).toBeNull();
  });
  test("omits deployment unless LIVEKIT_AGENT_DEPLOYMENT_TARGET is set", () => {
    expect(milkmanServerConfig(full)?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "" })?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "   " })?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "staging" })?.deployment).toBe("staging");
  });
});
