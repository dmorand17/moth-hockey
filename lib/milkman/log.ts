// The session log admins see in the Milkman panel: what was said on both sides,
// the tools the agent ran (sent by the agent on MILKMAN_LOG_TOPIC, see
// agent-milkman/src/milkman/debuglog.py), and the requests it made to this tab.
import type { RpcReply } from "./rpc";

export const MILKMAN_LOG_TOPIC = "milkman.log";

export type LogEntry = {
  id: string;
  /** ms since epoch; sorts the log. */
  at: number;
  kind: "you" | "milkman" | "tool" | "tab";
  text: string;
  detail?: string;
  error?: boolean;
};

export function toolEntries(json: string, streamId: string, at: number): LogEntry[] {
  let calls: unknown;
  try {
    calls = (JSON.parse(json) as { calls?: unknown }).calls;
  } catch {
    return [];
  }
  if (!Array.isArray(calls)) return [];
  return calls.map((c: { name?: unknown; args?: unknown; output?: unknown; error?: unknown }, i) => ({
    id: `${streamId}:${i}`,
    at,
    kind: "tool" as const,
    text: `${String(c.name)} ${String(c.args)}`,
    detail: String(c.output),
    error: c.error === true,
  }));
}

export function rpcEntry(id: string, at: number, method: string, payload: string, reply: RpcReply): LogEntry {
  return { id, at, kind: "tab", text: `${method} ${payload}`, detail: JSON.stringify(reply), error: !reply.ok };
}

export function transcriptEntry(
  t: { text: string; participantInfo: { identity: string }; streamInfo: { id: string; timestamp: number } },
  myIdentity: string,
): LogEntry {
  return {
    id: t.streamInfo.id,
    at: t.streamInfo.timestamp,
    kind: t.participantInfo.identity === myIdentity ? "you" : "milkman",
    text: t.text,
  };
}

/** Adds or replaces entries by id (transcripts grow as they stream), oldest first. */
export function mergeLog(log: LogEntry[], next: LogEntry[]): LogEntry[] {
  const byId = new Map(log.map((e) => [e.id, e]));
  for (const e of next) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.at - b.at);
}
