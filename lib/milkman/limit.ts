// Per-user session rate limit for the Milkman token route. Sliding windows,
// in memory: on Vercel each warm instance counts separately, so this is a soft
// guard against runaway clients, not a hard quota. The hard caps are the
// agent's own per-session time limit and the LiveKit/provider spend limits.

export type Window = { max: number; ms: number };
export const DEFAULT_WINDOWS: Window[] = [
  { max: 5, ms: 10 * 60_000 }, // 5 sessions per 10 minutes
  { max: 20, ms: 24 * 60 * 60_000 }, // 20 sessions per day
];

export type LimitResult = { ok: true } | { ok: false; retryAfterSec: number };

export class UserRateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private windows: Window[] = DEFAULT_WINDOWS, private maxKeys = 5000) {}

  /** Records a hit and returns ok, or the seconds until the user may retry. */
  take(userId: string, now = Date.now()): LimitResult {
    const longest = Math.max(...this.windows.map((w) => w.ms));
    const times = (this.hits.get(userId) ?? []).filter((t) => now - t < longest);
    for (const w of this.windows) {
      const inWindow = times.filter((t) => now - t < w.ms);
      if (inWindow.length >= w.max) {
        const retryAt = inWindow[inWindow.length - w.max] + w.ms;
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((retryAt - now) / 1000)) };
      }
    }
    times.push(now);
    this.hits.set(userId, times);
    if (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value as string);
    return { ok: true };
  }
}

export const milkmanLimiter = new UserRateLimiter();
