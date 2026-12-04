// Bearer-token auth for the scorekeeping MCP server (v1: one shared token from
// env). The token grants scorekeeper powers only: the MCP tools can write to
// live games and nothing else. Per-user hashed tokens are a later step.

import { createHash, timingSafeEqual } from "node:crypto";

export const MIN_TOKEN_LENGTH = 32;

export type McpConfig = { token: string };

/** Null (route answers 404) unless MCP_ENABLED=1 and a strong MCP_API_TOKEN is set. */
export function mcpConfig(env: Record<string, string | undefined> = process.env): McpConfig | null {
  if (env.MCP_ENABLED !== "1") return null;
  const token = env.MCP_API_TOKEN?.trim();
  if (!token || token.length < MIN_TOKEN_LENGTH) return null;
  return { token };
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time check of an `Authorization: Bearer <token>` header. */
export function bearerMatches(header: string | null | undefined, expected: string): boolean {
  if (!header) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  return timingSafeEqual(digest(m[1].trim()), digest(expected));
}
