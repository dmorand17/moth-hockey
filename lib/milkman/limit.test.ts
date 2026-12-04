import { describe, expect, test } from "bun:test";
import { UserRateLimiter } from "./limit";

describe("UserRateLimiter", () => {
  const windows = [
    { max: 2, ms: 60_000 },
    { max: 3, ms: 3_600_000 },
  ];
  test("limits per user, not globally", () => {
    const l = new UserRateLimiter(windows);
    expect(l.take("a", 0).ok).toBe(true);
    expect(l.take("a", 1).ok).toBe(true);
    expect(l.take("a", 2).ok).toBe(false);
    expect(l.take("b", 2).ok).toBe(true);
  });
  test("reports when to retry and recovers", () => {
    const l = new UserRateLimiter(windows);
    l.take("a", 0);
    l.take("a", 10_000);
    const r = l.take("a", 20_000);
    expect(r).toEqual({ ok: false, retryAfterSec: 40 });
    expect(l.take("a", 61_000).ok).toBe(true);
  });
  test("applies the longer window too", () => {
    const l = new UserRateLimiter(windows);
    for (const t of [0, 100_000, 200_000]) expect(l.take("a", t).ok).toBe(true);
    expect(l.take("a", 300_000).ok).toBe(false);
    expect(l.take("a", 3_600_001).ok).toBe(true);
  });
  test("bounds memory", () => {
    const l = new UserRateLimiter(windows, 2);
    l.take("a", 0);
    l.take("b", 0);
    l.take("c", 0);
    expect(l.take("a", 1).ok).toBe(true); // evicted, so fresh
  });
});
