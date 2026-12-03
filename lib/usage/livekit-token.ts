import { createHmac } from "node:crypto";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** HS256 JWT with the `roomList` grant the Analytics API requires. */
export function analyticsToken(apiKey: string, apiSecret: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: apiKey, nbf: nowSec - 10, exp: nowSec + 600, video: { roomList: true } }));
  const sig = createHmac("sha256", apiSecret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
