// Short-lived signed pass that lets the Milkman agent call the read-only data
// routes on behalf of one signed-in user. The token route mints it (only after
// a valid Supabase session), the agent just forwards it, and the data routes
// verify it. The agent never holds a signing secret or a database key.
import { createHmac, timingSafeEqual } from "node:crypto";

export type ToolClaims = { uid: string; pid: string | null; exp: number };

const b64 = (b: Buffer) => b.toString("base64url");

export function signToolToken(claims: ToolClaims, secret: string): string {
  const body = b64(Buffer.from(JSON.stringify(claims)));
  const sig = b64(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyToolToken(token: string | null | undefined, secret: string, nowMs = Date.now()): ToolClaims | null {
  if (!token) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString()) as ToolClaims;
    if (typeof c.uid !== "string" || typeof c.exp !== "number" || c.exp * 1000 < nowMs) return null;
    return { uid: c.uid, pid: typeof c.pid === "string" ? c.pid : null, exp: c.exp };
  } catch {
    return null;
  }
}
