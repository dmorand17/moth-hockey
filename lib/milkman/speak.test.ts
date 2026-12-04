import { describe, expect, test } from "bun:test";
import { joinList, speakWhen } from "./speak";

// 2026-12-02 is a Wednesday. 8:20 PM EST = 01:20 UTC the next day.
const now = new Date("2026-12-02T15:00:00Z"); // 10 AM Eastern, Wednesday

describe("speakWhen (America/New_York)", () => {
  test("uses the league timezone, not UTC", () => {
    // 01:20Z on Dec 3 is 8:20 PM Eastern on Dec 2 -> still today.
    expect(speakWhen("2026-12-03T01:20:00Z", now)).toBe("today at 8:20 PM");
  });
  test("tomorrow, weekday, and far dates", () => {
    expect(speakWhen("2026-12-04T00:00:00Z", now)).toBe("tomorrow at 7 PM");
    expect(speakWhen("2026-12-06T01:40:00Z", now)).toBe("Saturday at 8:40 PM");
    expect(speakWhen("2026-12-17T01:20:00Z", now)).toBe("Wednesday, December 16 at 8:20 PM");
  });
  test("handles DST (EDT in summer)", () => {
    const summer = new Date("2026-07-01T15:00:00Z");
    expect(speakWhen("2026-07-02T00:20:00Z", summer)).toBe("today at 8:20 PM");
  });
  test("yesterday", () => {
    expect(speakWhen("2026-12-02T01:20:00Z", now)).toBe("yesterday at 8:20 PM");
  });
});

describe("joinList", () => {
  test("joins naturally", () => {
    expect(joinList(["a"])).toBe("a");
    expect(joinList(["a", "b"])).toBe("a and b");
    expect(joinList(["a", "b", "c"])).toBe("a, b, and c");
  });
});
