import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { analyticsToken } from "./livekit-token";

test("analyticsToken is an HS256 JWT with the roomList grant and a valid signature", () => {
  const t = analyticsToken("APIkey", "secret", 1_000_000);
  const [h, b, sig] = t.split(".");
  expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "HS256", typ: "JWT" });
  const body = JSON.parse(Buffer.from(b, "base64url").toString());
  expect(body).toMatchObject({ iss: "APIkey", exp: 1_000_600, video: { roomList: true } });
  expect(sig).toBe(createHmac("sha256", "secret").update(`${h}.${b}`).digest("base64url"));
});
