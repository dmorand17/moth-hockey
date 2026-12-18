// The warning shown before a call ends on its own: the agent leaves after 30 s of
// quiet or at 3 minutes (apps/agents/milkman config: MILKMAN_IDLE_SECONDS, MILKMAN_MAX_SECONDS).
export const AGENT_IDLE_MS = 30_000;
export const AGENT_MAX_MS = 180_000;
const IDLE_WARN_MS = 8_000;
const CAP_WARN_MS = 30_000;

export type CallWarning = { kind: "idle" | "cap"; seconds: number };

/** Whole seconds until the call ends, when that is close; otherwise null. */
export function callWarning({ now, lastActivity, startedAt }: { now: number; lastActivity: number; startedAt: number }): CallWarning | null {
  const idleLeft = lastActivity + AGENT_IDLE_MS - now;
  const capLeft = startedAt + AGENT_MAX_MS - now;
  const idle = idleLeft <= IDLE_WARN_MS ? idleLeft : Infinity;
  const cap = capLeft <= CAP_WARN_MS ? capLeft : Infinity;
  const left = Math.min(idle, cap);
  if (left === Infinity) return null;
  return { kind: cap <= idle ? "cap" : "idle", seconds: Math.max(1, Math.ceil(left / 1000)) };
}
