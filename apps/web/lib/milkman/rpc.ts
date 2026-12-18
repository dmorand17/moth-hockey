// The contract between the Milkman agent and the open browser tab. The agent
// calls these LiveKit RPC methods on the person's tab; the tab runs them as the
// signed-in user (existing server actions, existing permissions). The agent
// holds no write access. Everything the agent sends is untrusted input: it is
// parsed and re-validated here, and again by the server actions themselves.
// apps/agents/milkman/src/milkman/rpc.py mirrors the method names and reply shape.
// Docs: https://docs.livekit.io/transport/data/rpc/
import { BODY_MAX } from "@/lib/board";

export const MILKMAN_RPC = {
  navigate: "milkman.navigate",
  availabilityPrepare: "milkman.availability.prepare",
  boardPrepare: "milkman.board.prepare",
  confirm: "milkman.confirm",
  cancel: "milkman.cancel",
  checkinRead: "milkman.checkin.read",
  checkinSet: "milkman.checkin.set",
  checkinAddSub: "milkman.checkin.addSub",
} as const;
export type MilkmanRpcMethod = (typeof MILKMAN_RPC)[keyof typeof MILKMAN_RPC];

/** The only places the agent can send the tab. Paths are never taken from the agent. */
export const PAGE_PATHS = {
  standings: "/standings",
  schedule: "/schedule",
  stats: "/stats",
  board: "/",
} as const;
export type PageKey = keyof typeof PAGE_PATHS;

/** Voice posts are shorter than the 2000 character UI limit: they are read back aloud. */
export const VOICE_POST_MAX = Math.min(500, BODY_MAX);
/** Writes per Milkman session (the DB also rate limits posts). */
export const MAX_WRITES_PER_SESSION = 3;
/** A prepared write must be confirmed within this long. */
export const PENDING_TTL_MS = 90_000;
const MAX_PAYLOAD_CHARS = 4096;

export type RpcReply =
  | { ok: true; say: string; pendingId?: string }
  /** A question for the person; the agent speaks it and waits. */
  | { ok: false; ask: string }
  | { ok: false; error: string };

export type AvailabilityStatus = "in" | "out";
export type MarkAvailabilityInput = {
  status: AvailabilityStatus;
  /** The agent asked for a game after the next one. Refused: only the next game can change. */
  laterGame: boolean;
};

function parseObject(payload: string): Record<string, unknown> | null {
  if (typeof payload !== "string" || payload.length > MAX_PAYLOAD_CHARS) return null;
  try {
    const v: unknown = JSON.parse(payload);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parseNavigate(payload: string): { page: PageKey } | null {
  const o = parseObject(payload);
  if (!o || typeof o.page !== "string") return null;
  return Object.hasOwn(PAGE_PATHS, o.page) ? { page: o.page as PageKey } : null;
}

export function parseMarkAvailability(payload: string): MarkAvailabilityInput | null {
  const o = parseObject(payload);
  if (!o || (o.status !== "in" && o.status !== "out")) return null;
  // Older agents send game: "current" | "future" (and when); only "future" matters now.
  return { status: o.status, laterGame: o.game === "future" };
}

/** Whitespace-normalized body, or an error the agent can speak. */
export function parseBoardPost(payload: string): { ok: true; body: string } | { ok: false; error: string } {
  const o = parseObject(payload);
  if (!o || typeof o.body !== "string") return { ok: false, error: "I didn't catch a message to post." };
  const body = o.body.replace(/[ \t]+/g, " ").trim();
  if (!body) return { ok: false, error: "That message was empty." };
  if (body.length > VOICE_POST_MAX) {
    return { ok: false, error: `That's too long for me to post by voice. Keep it under ${VOICE_POST_MAX} characters.` };
  }
  return { ok: true, body };
}

export function parseConfirm(payload: string): { pendingId: string } | null {
  const o = parseObject(payload);
  if (!o || typeof o.pendingId !== "string" || o.pendingId.length === 0 || o.pendingId.length > 64) return null;
  return { pendingId: o.pendingId };
}

/** Names and teams as heard; anything longer isn't a name. */
const NAME_MAX = 80;
const name = (v: unknown): string | null | undefined => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.length > NAME_MAX) return undefined;
  return v.trim() || null;
};

export function parseCheckinSet(payload: string): { team: string | null; player: string; status: "in" | "out" } | null {
  const o = parseObject(payload);
  if (!o || (o.status !== "in" && o.status !== "out")) return null;
  const team = name(o.team);
  const player = name(o.player);
  if (team === undefined || !player) return null;
  return { team, player, status: o.status };
}

export function parseCheckinAddSub(payload: string): { team: string | null; player: string; position: string | null } | null {
  const o = parseObject(payload);
  if (!o) return null;
  const team = name(o.team);
  const player = name(o.player);
  const position = name(o.position);
  if (team === undefined || position === undefined || !player) return null;
  return { team, player, position };
}
