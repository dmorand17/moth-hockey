// The session log admins see in the Milkman panel: what was said on both sides,
// the tools the agent ran (sent by the agent on MILKMAN_LOG_TOPIC, see
// apps/agents/milkman/src/milkman/debuglog.py), and the requests it made to this tab.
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
  t: {
    text: string;
    participantInfo: { identity: string };
    streamInfo: { id: string; timestamp: number; attributes?: Record<string, string> };
  },
  myIdentity: string,
): LogEntry {
  return {
    // Interim and final transcripts of one utterance come as separate streams sharing a segment id.
    id: t.streamInfo.attributes?.["lk.segment_id"] ?? t.streamInfo.id,
    at: t.streamInfo.timestamp,
    kind: t.participantInfo.identity === myIdentity ? "you" : "milkman",
    text: t.text,
  };
}

/** Adds or replaces entries by id (transcripts grow as they stream), oldest first; a replaced entry keeps its place. */
export function mergeLog(log: LogEntry[], next: LogEntry[]): LogEntry[] {
  const byId = new Map(log.map((e) => [e.id, e]));
  for (const e of next) {
    const prev = byId.get(e.id);
    byId.set(e.id, prev ? { ...e, at: prev.at } : e);
  }
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

/** A run of tool and tab lines between two chat messages, shown folded. */
export type StepGroup = { id: string; kind: "steps"; steps: LogEntry[] };

/** The chat as shown: messages as they are, each run of tool and tab lines folded into one group. */
export function chatItems(log: LogEntry[]): (LogEntry | StepGroup)[] {
  const items: (LogEntry | StepGroup)[] = [];
  for (const e of log) {
    if (e.kind === "you" || e.kind === "milkman") {
      items.push(e);
      continue;
    }
    const last = items.at(-1);
    if (last?.kind === "steps") last.steps.push(e);
    else items.push({ id: e.id, kind: "steps", steps: [e] });
  }
  return items;
}

/** A step's result in words: the tab's reply carries them in `say` or `error`. */
export function stepResult(e: LogEntry): string {
  if (!e.detail) return "";
  if (e.kind !== "tab") return e.detail;
  try {
    const reply = JSON.parse(e.detail) as { say?: string; error?: string };
    return reply.say ?? reply.error ?? e.detail;
  } catch {
    return e.detail;
  }
}
