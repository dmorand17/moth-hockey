import { describe, expect, test } from "bun:test";
import { clampClock, periodStartClock, validateGoal, validatePenalty } from "./validate";

const g = { home_team_id: "h", away_team_id: "a" };
const goal = { teamId: "h", scorerId: "p1", assist1Id: "p2", assist2Id: null, period: 2, clockSeconds: 300 };
const pen = {
  committingTeamId: "a",
  offenderId: "p9",
  penaltyType: "tripping" as const,
  shotTakerId: "p1",
  shotResult: "saved" as const,
  period: 1,
  clockSeconds: 10,
};

describe("validateGoal", () => {
  test("accepts a normal goal", () => expect(validateGoal(g, goal)).toBeNull());
  test("rejects a team not in the game", () => expect(validateGoal(g, { ...goal, teamId: "x" })).toContain("not in this game"));
  test("rejects a missing scorer", () => expect(validateGoal(g, { ...goal, scorerId: "" })).toBe("Scorer required."));
  test("rejects a self-assist or a double assist", () => {
    expect(validateGoal(g, { ...goal, assist1Id: "p1" })).not.toBeNull();
    expect(validateGoal(g, { ...goal, assist2Id: "p2" })).not.toBeNull();
  });
  test("rejects a bad period or clock", () => {
    expect(validateGoal(g, { ...goal, period: 0 })).toBe("Invalid period.");
    expect(validateGoal(g, { ...goal, clockSeconds: -1 })).toBe("Invalid clock.");
  });
});

describe("validatePenalty", () => {
  test("accepts a normal penalty", () => expect(validatePenalty(g, pen)).toBeNull());
  test("other needs a description", () => {
    expect(validatePenalty(g, { ...pen, penaltyType: "other" })).toContain("Describe");
    expect(validatePenalty(g, { ...pen, penaltyType: "other", penaltyTypeOther: "too many men" })).toBeNull();
  });
  test("rejects unknown types and missing shooter", () => {
    expect(validatePenalty(g, { ...pen, penaltyType: "spearing" as never })).toBe("Invalid penalty type.");
    expect(validatePenalty(g, { ...pen, shotTakerId: "" })).toContain("shot taker");
  });
});

describe("clock helpers", () => {
  test("clampClock", () => {
    expect(clampClock(-5)).toBe(0);
    expect(clampClock(12.7)).toBe(12);
    expect(clampClock(10_000)).toBe(5940);
  });
  test("periodStartClock", () => {
    expect(periodStartClock(1, 15)).toBe(900);
    expect(periodStartClock(2, null)).toBe(1020);
    expect(periodStartClock(4, 15)).toBe(300);
    expect(periodStartClock(5, 15)).toBe(0);
  });
});
