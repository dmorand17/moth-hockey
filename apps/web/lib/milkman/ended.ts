// What the panel shows after a Milkman session: why it ended, and a recap of
// what it changed. Agent reasons come from the agent's END_ATTRIBUTE
// (apps/agents/milkman/src/milkman/main.py); the rest are the tab's own.
import { MILKMAN_RPC, type RpcReply } from "./rpc";

/** Participant attribute the agent sets to its end reason just before it leaves. */
export const END_ATTRIBUTE = "milkman.end";

/** Agent reasons ("idle", "max duration", "user said goodbye", …) plus the tab's own "you" and "connection". */
export type EndReason = string | undefined;

const MESSAGES: Record<string, string> = {
  idle: "Ended after 30 seconds of quiet.",
  "max duration": "Ended at the 3-minute limit.",
  "user said goodbye": "You said bye.",
  you: "You ended the call.",
  connection: "Lost the connection.",
};

export const endedMessage = (reason: EndReason): string => (reason && MESSAGES[reason]) || "The Milkman hung up.";

const CHANGES: string[] = [MILKMAN_RPC.navigate, MILKMAN_RPC.confirm, MILKMAN_RPC.checkinSet, MILKMAN_RPC.checkinAddSub];

/** The reply's words when the call changed something, else null. */
export function doneLine(method: string, reply: RpcReply): string | null {
  if (!reply.ok || /\balready\b/i.test(reply.say)) return null;
  if (CHANGES.includes(method)) return reply.say;
  // On the check-in screen "mark me out" changes the row directly: no pendingId.
  if (method === MILKMAN_RPC.availabilityPrepare && !reply.pendingId) return reply.say;
  return null;
}
