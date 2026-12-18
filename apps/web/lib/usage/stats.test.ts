import { expect, test } from "bun:test";
import { breakdownByModelMetric, dailySeries, sessionsFrom, totalsSince, windowStarts, type UsageRow } from "./stats";

const row = (o: Partial<UsageRow>): UsageRow => ({
  created_at: "2026-12-02T15:00:00Z",
  source: "milkman",
  session_id: "s1",
  user_id: null,
  game_id: null,
  model: "m",
  metric: "llm_output_tokens",
  quantity: 1,
  est_cost_usd: 1,
  ...o,
});

const now = new Date("2026-12-02T20:00:00Z"); // 3 PM ET

test("windowStarts uses Eastern midnights (EST in December)", () => {
  expect(windowStarts(now)).toEqual({
    todayStart: "2026-12-02T05:00:00.000Z",
    monthStart: "2026-12-01T05:00:00.000Z",
    last30Start: "2026-11-03T05:00:00.000Z",
  });
});

test("window start follows the ET day, not the UTC day (11 PM ET Dec 1 is Dec 2 UTC)", () => {
  expect(windowStarts(new Date("2026-12-02T04:30:00Z")).todayStart).toBe("2026-12-01T05:00:00.000Z");
});

test("totalsSince sums cost, counts unpriced rows and distinct sessions", () => {
  const rows = [row({}), row({ metric: "x", est_cost_usd: null }), row({ session_id: "s2", est_cost_usd: 2.5 }), row({ created_at: "2026-11-01T00:00:00Z" })];
  expect(totalsSince(rows, "2026-12-02T05:00:00.000Z")).toEqual({ costUsd: 3.5, unpricedRows: 1, sessions: 2 });
});

test("dailySeries zero-fills 30 ET days and buckets by ET day", () => {
  const s = dailySeries([row({ created_at: "2026-12-02T03:00:00Z", est_cost_usd: 2 }), row({ est_cost_usd: 1 })], now, 30);
  expect(s).toHaveLength(30);
  expect(s[29]).toEqual({ date: "2026-12-02", costUsd: 1 });
  expect(s[28]).toEqual({ date: "2026-12-01", costUsd: 2 }); // 10 PM ET on Dec 1
  expect(s[0].date).toBe("2026-11-03");
  expect(s[10].costUsd).toBe(0);
});

test("breakdownByModelMetric and sessionsFrom group correctly", () => {
  const rows = [
    row({ model: "a", metric: "llm_output_tokens", quantity: 5, est_cost_usd: 1 }),
    row({ model: "a", metric: "llm_output_tokens", quantity: 5, session_id: "s2", est_cost_usd: 1 }),
    row({ model: "livekit/agent-session", metric: "agent_session_minutes", quantity: 30, est_cost_usd: 0.3 }),
  ];
  expect(breakdownByModelMetric(rows)[0]).toEqual({ model: "a", metric: "llm_output_tokens", quantity: 10, costUsd: 2 });
  const sessions = sessionsFrom(rows);
  expect(sessions).toHaveLength(2);
  expect(sessions.find((s) => s.sessionId === "s1")).toMatchObject({ agentMinutes: 30, costUsd: 1.3 });
});
