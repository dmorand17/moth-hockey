import { describe, expect, test } from "bun:test";
import { PAGE_PATHS, VOICE_POST_MAX, parseBoardPost, parseCheckinAddSub, parseCheckinSet, parseConfirm, parseMarkAvailability, parseNavigate } from "./rpc";

describe("parseNavigate", () => {
  test("accepts only known page keys, never paths", () => {
    expect(parseNavigate('{"page":"standings"}')).toEqual({ page: "standings" });
    expect(parseNavigate('{"page":"/admin"}')).toBeNull();
    expect(parseNavigate('{"page":"https://evil.test"}')).toBeNull();
    expect(parseNavigate('{"page":"constructor"}')).toBeNull();
    expect(parseNavigate("nope")).toBeNull();
    expect(Object.values(PAGE_PATHS).every((p) => p.startsWith("/"))).toBe(true);
  });
});

describe("parseMarkAvailability", () => {
  test("needs in or out, and flags a request for a later game", () => {
    expect(parseMarkAvailability('{"status":"out"}')).toEqual({ status: "out", laterGame: false });
    // An older agent still sends game: "current" or "future".
    expect(parseMarkAvailability('{"status":"in","game":"current"}')).toEqual({ status: "in", laterGame: false });
    expect(parseMarkAvailability('{"status":"out","game":"future","when":"next week"}')).toEqual({ status: "out", laterGame: true });
    expect(parseMarkAvailability('{"game":"current"}')).toBeNull();
    expect(parseMarkAvailability('{"status":"maybe"}')).toBeNull();
    expect(parseMarkAvailability("[]")).toBeNull();
  });
});

describe("parseBoardPost", () => {
  test("normalizes spaces and enforces the voice length cap", () => {
    expect(parseBoardPost('{"body":"  Good   game\\ttonight "}')).toEqual({ ok: true, body: "Good game tonight" });
    expect(parseBoardPost('{"body":"   "}').ok).toBe(false);
    expect(parseBoardPost("{}").ok).toBe(false);
    expect(parseBoardPost(JSON.stringify({ body: "a".repeat(VOICE_POST_MAX) })).ok).toBe(true);
    expect(parseBoardPost(JSON.stringify({ body: "a".repeat(VOICE_POST_MAX + 1) })).ok).toBe(false);
  });
  test("rejects oversized payloads outright", () => {
    expect(parseBoardPost(JSON.stringify({ body: "a".repeat(10_000) })).ok).toBe(false);
  });
});

describe("parseConfirm", () => {
  test("needs a short string id", () => {
    expect(parseConfirm('{"pendingId":"abc"}')).toEqual({ pendingId: "abc" });
    expect(parseConfirm('{"pendingId":""}')).toBeNull();
    expect(parseConfirm('{"pendingId":5}')).toBeNull();
    expect(parseConfirm(JSON.stringify({ pendingId: "x".repeat(65) }))).toBeNull();
  });
});

describe("check-in parsers", () => {
  test("set needs a player and in or out", () => {
    expect(parseCheckinSet('{"team":"Blue","player":"twelve","status":"out"}')).toEqual({ team: "Blue", player: "twelve", status: "out" });
    expect(parseCheckinSet('{"player":"Garvin","status":"in"}')).toEqual({ team: null, player: "Garvin", status: "in" });
    expect(parseCheckinSet('{"player":"","status":"in"}')).toBeNull();
    expect(parseCheckinSet('{"player":"Garvin","status":"maybe"}')).toBeNull();
    expect(parseCheckinSet(JSON.stringify({ player: "x".repeat(81), status: "in" }))).toBeNull();
    expect(parseCheckinSet(JSON.stringify({ team: "x".repeat(81), player: "Garvin", status: "in" }))).toBeNull();
  });
  test("add sub needs a player; team and position may be missing", () => {
    expect(parseCheckinAddSub('{"team":"Blue","player":"Jordan Lee","position":"forward"}')).toEqual({ team: "Blue", player: "Jordan Lee", position: "forward" });
    expect(parseCheckinAddSub('{"player":"Jordan Lee"}')).toEqual({ team: null, player: "Jordan Lee", position: null });
    expect(parseCheckinAddSub('{"team":"Blue"}')).toBeNull();
  });
});
