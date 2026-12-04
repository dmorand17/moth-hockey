import { createHash, timingSafeEqual } from "node:crypto";

export const MIN_TOKEN_LENGTH = 32;

/** Constant-time string compare (hashes first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export type AuthResult = { ok: true } | { ok: false; status: 401 | 503; error: string };

/**
 * Checks `Authorization: Bearer <token>` against USAGE_INGEST_TOKEN.
 * A missing or too-short (<32 chars) server token disables the endpoint
 * (503) rather than accepting a weak secret.
 */
export function checkIngestAuth(authorization: string | null, expected: string | undefined): AuthResult {
  if (!expected || expected.length < MIN_TOKEN_LENGTH) {
    return { ok: false, status: 503, error: "ingest_not_configured" };
  }
  const m = /^Bearer (.+)$/.exec(authorization ?? "");
  if (!m || !safeEqual(m[1], expected)) return { ok: false, status: 401, error: "unauthorized" };
  return { ok: true };
}
