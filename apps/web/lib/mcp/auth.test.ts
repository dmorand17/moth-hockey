import { describe, expect, test } from "bun:test";
import { bearerMatches, mcpConfig } from "./auth";

const TOKEN = "x".repeat(40);

describe("mcpConfig", () => {
  test("off unless MCP_ENABLED=1 with a strong token", () => {
    expect(mcpConfig({})).toBeNull();
    expect(mcpConfig({ MCP_API_TOKEN: TOKEN })).toBeNull();
    expect(mcpConfig({ MCP_ENABLED: "1" })).toBeNull();
    expect(mcpConfig({ MCP_ENABLED: "1", MCP_API_TOKEN: "short" })).toBeNull();
    expect(mcpConfig({ MCP_ENABLED: "1", MCP_API_TOKEN: TOKEN })).toEqual({ token: TOKEN });
  });
});

describe("bearerMatches", () => {
  test("accepts only the exact bearer token", () => {
    expect(bearerMatches(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(`Bearer ${TOKEN}y`, TOKEN)).toBe(false);
    expect(bearerMatches(TOKEN, TOKEN)).toBe(false);
    expect(bearerMatches(null, TOKEN)).toBe(false);
    expect(bearerMatches("Bearer ", TOKEN)).toBe(false);
  });
});
