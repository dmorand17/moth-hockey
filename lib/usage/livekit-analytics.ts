import "server-only";
import { analyticsToken } from "./livekit-token";

// Optional "LiveKit reported" numbers from the LiveKit Cloud Analytics API
// (https://docs.livekit.io/deploy/admin/analytics-api/). That API is Scale-plan
// only, covers the last 7 days, and reports connection minutes and bandwidth,
// not agent minutes or Inference spend, so it is a sanity check, not a bill.

export const analyticsEnabled = () =>
  process.env.LIVEKIT_ANALYTICS_ENABLED === "true" &&
  !!process.env.LIVEKIT_API_KEY &&
  !!process.env.LIVEKIT_API_SECRET &&
  !!process.env.LIVEKIT_PROJECT_ID;

export type LiveKitUsage =
  | { ok: true; sessions: number; connectionMinutes: number; bandwidthGb: number; from: string; to: string }
  | { ok: false; error: string };

type Ts = string | { seconds?: number | string };
const tsMs = (t: Ts | undefined) => (typeof t === "string" ? Date.parse(t) : Number(t?.seconds ?? 0) * 1000);

/** Last 7 days (the API's maximum lookback). Details are fetched per session, capped. */
export async function fetchLiveKitUsage(from: string, to: string, maxDetails = 50): Promise<LiveKitUsage> {
  const token = analyticsToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!);
  const base = `https://cloud-api.livekit.io/api/project/${encodeURIComponent(process.env.LIVEKIT_PROJECT_ID!)}`;
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const list = await fetch(`${base}/sessions?start=${from}&end=${to}&limit=100`, { headers, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!list.ok) return { ok: false, error: `LiveKit Analytics API returned ${list.status}${list.status === 401 || list.status === 403 ? " (needs a Scale plan and a key from this project)" : ""}` };
    const { sessions = [] } = (await list.json()) as { sessions?: { sessionId: string; bandwidthIn?: number; bandwidthOut?: number }[] };
    let bytes = 0;
    let minutes = 0;
    for (const s of sessions) bytes += Number(s.bandwidthIn ?? 0) + Number(s.bandwidthOut ?? 0);
    for (const s of sessions.slice(0, maxDetails)) {
      const d = await fetch(`${base}/sessions/${encodeURIComponent(s.sessionId)}`, { headers, cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (!d.ok) continue;
      const j = (await d.json()) as { connectionMinutes?: number; startTime?: Ts; endTime?: Ts };
      minutes += Number(j.connectionMinutes ?? Math.max(0, (tsMs(j.endTime) - tsMs(j.startTime)) / 60_000));
    }
    return { ok: true, sessions: sessions.length, connectionMinutes: minutes, bandwidthGb: bytes / 1e9, from, to };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
