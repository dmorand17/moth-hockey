import { describe, expect, test } from "bun:test";
import { signToolToken, verifyToolToken } from "./toolauth";

const now = 1_700_000_000_000;
const claims = { uid: "u1", pid: "p1", exp: now / 1000 + 600 };

describe("tool pass", () => {
  test("round-trips", () => {
    expect(verifyToolToken(signToolToken(claims, "s"), "s", now)).toEqual(claims);
  });
  test("null player id survives", () => {
    const c = { ...claims, pid: null };
    expect(verifyToolToken(signToolToken(c, "s"), "s", now)?.pid).toBeNull();
  });
  test("rejects wrong secret, tampering, expiry and junk", () => {
    const t = signToolToken(claims, "s");
    expect(verifyToolToken(t, "other", now)).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...claims, pid: "p2" })).toString("base64url");
    expect(verifyToolToken(`${forged}.${sig}`, "s", now)).toBeNull();
    expect(body).toBeTruthy();
    expect(verifyToolToken(t, "s", now + 601_000)).toBeNull();
    expect(verifyToolToken("garbage", "s", now)).toBeNull();
    expect(verifyToolToken(null, "s", now)).toBeNull();
    expect(verifyToolToken(`${t}.x`, "s", now)).toBeNull();
  });
});
