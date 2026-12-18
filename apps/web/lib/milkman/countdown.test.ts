import { expect, test } from "bun:test";
import { callWarning } from "./countdown";

const s = 1000;

test("nothing to say mid-call", () => {
  expect(callWarning({ now: 60 * s, lastActivity: 50 * s, startedAt: 0 })).toBeNull();
});

test("warns in the last 8 seconds of quiet before the agent's 30-second limit", () => {
  expect(callWarning({ now: 22 * s, lastActivity: 0, startedAt: 0 })).toEqual({ kind: "idle", seconds: 8 });
  expect(callWarning({ now: 29_200, lastActivity: 0, startedAt: 0 })).toEqual({ kind: "idle", seconds: 1 });
  expect(callWarning({ now: 21 * s, lastActivity: 0, startedAt: 0 })).toBeNull();
});

test("counts down the last 30 seconds of the 3-minute cap", () => {
  expect(callWarning({ now: 155 * s, lastActivity: 154 * s, startedAt: 0 })).toEqual({ kind: "cap", seconds: 25 });
});

test("the sooner end wins", () => {
  expect(callWarning({ now: 175 * s, lastActivity: 150 * s, startedAt: 0 })).toEqual({ kind: "cap", seconds: 5 });
  expect(callWarning({ now: 165 * s, lastActivity: 140 * s, startedAt: 0 })).toEqual({ kind: "idle", seconds: 5 });
});
