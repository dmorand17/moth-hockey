import { requireRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LEAGUE_TIME_ZONE } from "@/lib/timezone";
import { formatUsd } from "@/lib/usage/cost";
import { analyticsEnabled, fetchLiveKitUsage } from "@/lib/usage/livekit-analytics";
import {
  breakdownBy,
  breakdownByModelMetric,
  dailySeries,
  sessionsFrom,
  shiftDateKey,
  totalsSince,
  windowStarts,
  type UsageRow,
} from "@/lib/usage/stats";
import { DailyChart } from "./DailyChart";
import { PriceEditor } from "./PriceEditor";

export const dynamic = "force-dynamic";

const PAGE = 1000; // PostgREST's default max rows per request
const MAX_ROWS = 20_000;

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: LEAGUE_TIME_ZONE, dateStyle: "medium", timeStyle: "short" });

export default async function AdminCostsPage() {
  await requireRole(["admin"]);
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  const w = windowStarts(now);
  const since = w.monthStart < w.last30Start ? w.monthStart : w.last30Start;

  const rows: UsageRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data } = await supabase
      .from("ai_usage_events")
      .select("created_at, source, session_id, user_id, game_id, model, metric, quantity, est_cost_usd")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    rows.push(...(data ?? []).map((r) => ({ ...r, quantity: Number(r.quantity), est_cost_usd: r.est_cost_usd == null ? null : Number(r.est_cost_usd) })));
    if (!data || data.length < PAGE) break;
  }

  const { data: priceData } = await supabase
    .from("ai_price_table")
    .select("id, model, unit, usd_per_unit, effective_from, note")
    .order("model")
    .order("unit")
    .order("effective_from", { ascending: false });
  const prices = (priceData ?? []).map((p) => ({ ...p, usd_per_unit: Number(p.usd_per_unit) }));

  const last30 = rows.filter((r) => r.created_at >= w.last30Start);
  const month = rows.filter((r) => r.created_at >= w.monthStart);
  const totals = [
    { label: "Today", t: totalsSince(rows, w.todayStart) },
    { label: "This month", t: totalsSince(rows, w.monthStart) },
    { label: "Last 30 days", t: totalsSince(rows, w.last30Start) },
  ];
  const bySource = breakdownBy(last30, (r) => r.source);
  const byModel = breakdownByModelMetric(last30);
  const series = dailySeries(last30, now, 30);
  const sessions = sessionsFrom(last30).slice(0, 50);

  const userIds = [...new Set(sessions.map((s) => s.userId).filter((v): v is string => !!v))];
  const { data: profiles } = userIds.length
    ? await supabase.from("user_profiles").select("user_id, email, full_name").in("user_id", userIds)
    : { data: [] };
  const who = new Map((profiles ?? []).map((p) => [p.user_id, p.full_name || p.email]));

  // Optional LiveKit-reported panel (flag + Scale plan).
  let lk: Awaited<ReturnType<typeof fetchLiveKitUsage>> | null = null;
  let lkSelfMinutes = 0;
  if (analyticsEnabled()) {
    const today = now.toISOString().slice(0, 10);
    const from = shiftDateKey(today, -6);
    lk = await fetchLiveKitUsage(from, today);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    lkSelfMinutes = rows
      .filter((r) => r.metric === "agent_session_minutes" && r.created_at >= sevenDaysAgo)
      .reduce((a, r) => a + r.quantity, 0);
  }

  return (
    <div className="space-y-8">
      <header>
        <h2 className="font-display text-xl tracking-[0.04em] text-ink">COSTS</h2>
        <p className="text-ink-dim text-[12px] mt-1">
          Estimated LiveKit and AI spend, from usage the agents and site report (see docs/COSTS.md). Days and months are
          Eastern time. Estimates use list prices below and ignore plan-included minutes and credits, so the real bill is
          lower.
        </p>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        {totals.map(({ label, t }) => (
          <div key={label} className="panel p-4">
            <p className="eyebrow">{label}</p>
            <p className="font-display text-3xl text-ink mt-1">{formatUsd(t.costUsd)}</p>
            <p className="text-[12px] text-ink-dim mt-1">
              {t.sessions} session{t.sessions === 1 ? "" : "s"}
              {t.unpricedRows > 0 && <span className="text-[#fbbf24]"> · {t.unpricedRows} unpriced row{t.unpricedRows === 1 ? "" : "s"}</span>}
            </p>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h3 className="eyebrow">Daily estimated cost · last 30 days</h3>
        <div className="panel p-4">
          <DailyChart points={series} />
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="eyebrow">By source · last 30 days</h3>
          <div className="panel overflow-x-auto">
            <table className="board-table">
              <thead>
                <tr>
                  <th className="text-left pl-5">Source</th>
                  <th className="text-right pr-5">Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {bySource.length === 0 && (
                  <tr>
                    <td colSpan={2} className="pl-5 text-ink-dim text-sm">No usage recorded yet.</td>
                  </tr>
                )}
                {bySource.map((r) => (
                  <tr key={r.key}>
                    <td className="pl-5 font-mono text-[12px]">{r.key}</td>
                    <td className="text-right pr-5 font-mono text-[12px]">{formatUsd(r.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="eyebrow">By model and metric · last 30 days</h3>
          <div className="panel overflow-x-auto">
            <table className="board-table">
              <thead>
                <tr>
                  <th className="text-left pl-5">Model</th>
                  <th className="text-left">Metric</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right pr-5">Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {byModel.map((r) => (
                  <tr key={`${r.model}-${r.metric}`}>
                    <td className="pl-5 font-mono text-[12px]">{r.model}</td>
                    <td className="font-mono text-[12px] text-ink-dim">{r.metric}</td>
                    <td className="text-right font-mono text-[12px]">{+r.quantity.toFixed(2)}</td>
                    <td className="text-right pr-5 font-mono text-[12px]">{formatUsd(r.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="eyebrow">Sessions · last 30 days (latest 50)</h3>
        <div className="panel overflow-x-auto">
          <table className="board-table">
            <thead>
              <tr>
                <th className="text-left pl-5">Started (ET)</th>
                <th className="text-left">Source</th>
                <th className="text-left">User</th>
                <th className="text-left">Game</th>
                <th className="text-right">Agent min</th>
                <th className="text-left">Models</th>
                <th className="text-right pr-5">Est. cost</th>
              </tr>
            </thead>
            <tbody>
              {sessions.length === 0 && (
                <tr>
                  <td colSpan={7} className="pl-5 text-ink-dim text-sm">No sessions yet.</td>
                </tr>
              )}
              {sessions.map((s) => (
                <tr key={`${s.source}:${s.sessionId}`}>
                  <td className="pl-5 text-[12px]">{fmtTime(s.startedAt)}</td>
                  <td className="font-mono text-[12px]">{s.source}</td>
                  <td className="text-[12px]">{s.userId ? who.get(s.userId) ?? s.userId.slice(0, 8) : "—"}</td>
                  <td className="font-mono text-[12px]">{s.gameId ? s.gameId.slice(0, 8) : "—"}</td>
                  <td className="text-right font-mono text-[12px]">{s.agentMinutes ? s.agentMinutes.toFixed(1) : "—"}</td>
                  <td className="text-[11px] text-ink-dim">{s.models.join(", ")}</td>
                  <td className="text-right pr-5 font-mono text-[12px]">
                    {formatUsd(s.costUsd)}
                    {s.unpriced && <span className="text-[#fbbf24]" title="Some rows have no price"> *</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-ink-faint text-[11px]">This month so far: {formatUsd(totalsSince(month, w.monthStart).costUsd)}. * = a row had no price; add one below.</p>
      </section>

      {lk && (
        <section className="space-y-2">
          <h3 className="eyebrow">LiveKit reported · last 7 days</h3>
          <div className="panel p-4 text-[13px] space-y-1">
            {lk.ok ? (
              <>
                <p>LiveKit Cloud: {lk.sessions} room session{lk.sessions === 1 ? "" : "s"}, {Math.round(lk.connectionMinutes)} connection minutes (all participants), {lk.bandwidthGb.toFixed(2)} GB.</p>
                <p>Self-tracked: {lkSelfMinutes.toFixed(1)} agent session minutes.</p>
                <p className="text-ink-faint text-[11px]">
                  These measure different things: connection minutes count every participant (you plus the agent), so
                  expect roughly 2× the agent minutes for a one-agent room. LiveKit&apos;s Analytics API does not expose
                  Inference or agent-minute spend; check Billing in the LiveKit Cloud dashboard for the invoice.
                </p>
              </>
            ) : (
              <p className="text-[#fbbf24]">{lk.error}</p>
            )}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="eyebrow">Price table</h3>
        <PriceEditor prices={prices} />
      </section>
    </div>
  );
}
