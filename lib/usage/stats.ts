import { leagueDateKey, startOfLeagueDay } from "@/lib/timezone";

// Pure aggregation for /admin/costs. All "days" are America/New_York days.

export type UsageRow = {
  created_at: string;
  source: string;
  session_id: string;
  user_id: string | null;
  game_id: string | null;
  model: string;
  metric: string;
  quantity: number;
  est_cost_usd: number | null;
};

const cost = (r: UsageRow) => Number(r.est_cost_usd ?? 0);

/** `YYYY-MM-DD` shifted by whole days (calendar arithmetic, DST-proof). */
export function shiftDateKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export type Windows = { todayStart: string; monthStart: string; last30Start: string };

/** UTC instants at which "today", "this month" and "last 30 days" begin in NY. */
export function windowStarts(now: Date): Windows {
  const today = leagueDateKey(now.toISOString());
  return {
    todayStart: startOfLeagueDay(today),
    monthStart: startOfLeagueDay(`${today.slice(0, 7)}-01`),
    last30Start: startOfLeagueDay(shiftDateKey(today, -29)),
  };
}

export type Totals = { costUsd: number; unpricedRows: number; sessions: number };

export function totalsSince(rows: UsageRow[], sinceIso: string): Totals {
  let costUsd = 0;
  let unpricedRows = 0;
  const sessions = new Set<string>();
  for (const r of rows) {
    if (r.created_at < sinceIso) continue;
    costUsd += cost(r);
    if (r.est_cost_usd == null) unpricedRows++;
    sessions.add(`${r.source}:${r.session_id}`);
  }
  return { costUsd, unpricedRows, sessions: sessions.size };
}

export type BreakdownRow = { key: string; costUsd: number; quantity?: number };

export function breakdownBy(rows: UsageRow[], keyOf: (r: UsageRow) => string): BreakdownRow[] {
  const map = new Map<string, number>();
  for (const r of rows) map.set(keyOf(r), (map.get(keyOf(r)) ?? 0) + cost(r));
  return [...map].map(([key, costUsd]) => ({ key, costUsd })).sort((a, b) => b.costUsd - a.costUsd);
}

export type ModelMetricRow = { model: string; metric: string; quantity: number; costUsd: number };

export function breakdownByModelMetric(rows: UsageRow[]): ModelMetricRow[] {
  const map = new Map<string, ModelMetricRow>();
  for (const r of rows) {
    const k = `${r.model}\u0000${r.metric}`;
    const cur = map.get(k) ?? { model: r.model, metric: r.metric, quantity: 0, costUsd: 0 };
    cur.quantity += Number(r.quantity);
    cur.costUsd += cost(r);
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => b.costUsd - a.costUsd);
}

export type DayPoint = { date: string; costUsd: number };

/** One point per NY day for the last `days` days ending today, zero-filled. */
export function dailySeries(rows: UsageRow[], now: Date, days = 30): DayPoint[] {
  const today = leagueDateKey(now.toISOString());
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const k = leagueDateKey(r.created_at);
    byDay.set(k, (byDay.get(k) ?? 0) + cost(r));
  }
  return Array.from({ length: days }, (_, i) => {
    const date = shiftDateKey(today, i - (days - 1));
    return { date, costUsd: byDay.get(date) ?? 0 };
  });
}

export type SessionRow = {
  source: string;
  sessionId: string;
  startedAt: string;
  userId: string | null;
  gameId: string | null;
  costUsd: number;
  unpriced: boolean;
  agentMinutes: number;
  models: string[];
};

export function sessionsFrom(rows: UsageRow[]): SessionRow[] {
  const map = new Map<string, SessionRow>();
  for (const r of rows) {
    const k = `${r.source}:${r.session_id}`;
    const cur =
      map.get(k) ??
      ({
        source: r.source,
        sessionId: r.session_id,
        startedAt: r.created_at,
        userId: r.user_id,
        gameId: r.game_id,
        costUsd: 0,
        unpriced: false,
        agentMinutes: 0,
        models: [],
      } satisfies SessionRow);
    if (r.created_at < cur.startedAt) cur.startedAt = r.created_at;
    cur.costUsd += cost(r);
    if (r.est_cost_usd == null) cur.unpriced = true;
    if (r.metric === "agent_session_minutes") cur.agentMinutes += Number(r.quantity);
    if (!cur.models.includes(r.model)) cur.models.push(r.model);
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}
