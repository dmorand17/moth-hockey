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
  test("omits deployment unless LIVEKIT_AGENT_DEPLOYMENT_TARGET is set", () => {
    expect(milkmanServerConfig(full)?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "" })?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "   " })?.deployment).toBeUndefined();
    expect(milkmanServerConfig({ ...full, LIVEKIT_AGENT_DEPLOYMENT_TARGET: "staging" })?.deployment).toBe("staging");
  });
});
