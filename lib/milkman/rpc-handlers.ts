// The tab side of the Milkman's RPC bridge, as plain functions so it can be
// tested without React or LiveKit. components/MilkmanButton.tsx registers one
// LiveKit RPC method per entry of `handlers` and supplies the deps (existing
// server actions, the router).
//
// Writes are two steps. `prepare` validates and stores ONE pending action here
// in the tab and returns a read-back for the agent to speak; nothing is written.
// `confirm` runs the stored action, once, only for the id this tab issued, only
// before it expires. The agent can only name an id, never supply the text or the
// game again, so what runs is exactly what was read back.
import type { ActionResult } from "@/lib/action-result";
import { describeGame, pickAvailabilityGame, type MyGames } from "./availability";
import {
  MAX_WRITES_PER_SESSION,
  MILKMAN_RPC,
  PAGE_PATHS,
  PENDING_TTL_MS,
  parseBoardPost,
  parseConfirm,
  parseMarkAvailability,
  parseNavigate,
  type RpcReply,
} from "./rpc";

export type RpcDeps = {
  navigate(path: string): void;
  /** Re-fetch the page after a write so the person sees it. */
  refresh(): void;
  /** Viewer's own upcoming games (server action, runs as the signed-in user). */
  listGames(): Promise<MyGames>;
  /** Checks the viewer may post and the text is valid, without writing. */
  preflightPost(body: string): Promise<ActionResult>;
  /** `setAvailability({ gameId, status })` from app/account/actions. */
  setAvailability(gameId: string, status: "in" | "out"): Promise<ActionResult>;
  /** `createPost({ body, gameId: null })` from app/post-actions. */
  post(body: string): Promise<ActionResult>;
  /** Shows what is waiting for a yes (or null when nothing is). */
  onPending?(label: string | null): void;
  now?(): number;
  newId?(): string;
};

type Pending = { id: string; label: string; done: string; expiresAt: number; run: () => Promise<ActionResult>; after: () => void };

const err = (error: string): RpcReply => ({ ok: false, error });

export function createMilkmanRpc(deps: RpcDeps) {
  const now = () => deps.now?.() ?? Date.now();
  const newId = deps.newId ?? (() => crypto.randomUUID());
  let pending: Pending | null = null;
  let writes = 0;

  const setPending = (p: Pending | null) => {
    pending = p;
    deps.onPending?.(p ? p.label : null);
  };

  const navigate = async (payload: string): Promise<RpcReply> => {
    const input = parseNavigate(payload);
    if (!input) return err("I can show standings, schedule, stats, or the message board.");
    deps.navigate(PAGE_PATHS[input.page]);
    return { ok: true, say: `Opened ${input.page === "board" ? "the message board" : input.page}.` };
  };

  const availabilityPrepare = async (payload: string): Promise<RpcReply> => {
    const input = parseMarkAvailability(payload);
    if (!input) return err("Tell me whether you want in or out, and whether that's the current game or a future game.");
    if (writes >= MAX_WRITES_PER_SESSION) return err("That's enough changes for one chat. Use the app for more.");
    const mine = await deps.listGames();
    if (!mine.ok) return err(mine.error);
    // A live game is not "current": current is the Account page's next scheduled
    // game. Only if there is nothing upcoming does a live game mean you're locked.
    if (mine.games.length === 0 && mine.live) {
      return err(
        `Your game${mine.live.opponent ? ` against ${mine.live.opponent}` : ""} has already started, so your availability is locked.`,
      );
    }
    const pick = pickAvailabilityGame(mine.games, input, new Date(now()));
    if (pick.kind === "none") return err(pick.message);
    if (pick.kind === "ask") return { ok: false, ask: pick.question };

    const game = pick.game;
    const text = describeGame(game, new Date(now()));
    const verb = input.status;
    if (game.mine === verb) return { ok: true, say: `You're already marked ${verb} for ${text}. Nothing to change.` };

    const id = newId();
    setPending({
      id,
      label: `Mark me ${verb}: ${text}`,
      done: `Done. You're ${verb} for ${text}.`,
      expiresAt: now() + PENDING_TTL_MS,
      run: () => deps.setAvailability(game.id, verb),
      after: () => deps.refresh(),
    });
    return { ok: true, say: `Mark you ${verb} for ${text}.`, pendingId: id };
  };

  const boardPrepare = async (payload: string): Promise<RpcReply> => {
    const parsed = parseBoardPost(payload);
    if (!parsed.ok) return err(parsed.error);
    if (writes >= MAX_WRITES_PER_SESSION) return err("That's enough posts for one chat. Use the app for more.");
    const check = await deps.preflightPost(parsed.body);
    if (!check.ok) return err(check.error);
    const id = newId();
    setPending({
      id,
      label: `Post: “${parsed.body}”`,
      done: "Posted.",
      expiresAt: now() + PENDING_TTL_MS,
      run: () => deps.post(parsed.body),
      after: () => {
        deps.navigate(PAGE_PATHS.board);
        deps.refresh();
      },
    });
    return { ok: true, say: parsed.body, pendingId: id };
  };

  const confirm = async (payload: string): Promise<RpcReply> => {
    const input = parseConfirm(payload);
    const p = pending;
    if (!input || !p || p.id !== input.pendingId) return err("There's nothing waiting to confirm.");
    // Single use: clear first so a repeat call can't run it twice.
    setPending(null);
    if (now() > p.expiresAt) return err("That took too long. Ask me again.");
    if (writes >= MAX_WRITES_PER_SESSION) return err("That's enough changes for one chat.");
    writes += 1;
    const res = await p.run();
    if (!res.ok) return err(res.error);
    p.after();
    return { ok: true, say: p.done };
  };

  const cancel = async (): Promise<RpcReply> => {
    setPending(null);
    return { ok: true, say: "Cancelled." };
  };

  const handlers: Record<string, (payload: string) => Promise<RpcReply>> = {
    [MILKMAN_RPC.navigate]: navigate,
    [MILKMAN_RPC.availabilityPrepare]: availabilityPrepare,
    [MILKMAN_RPC.boardPrepare]: boardPrepare,
    [MILKMAN_RPC.confirm]: confirm,
    [MILKMAN_RPC.cancel]: cancel,
  };

  /** Never throws: a failed action becomes a spoken error. */
  const handle = async (method: string, payload: string): Promise<RpcReply> => {
    const fn = handlers[method];
    if (!fn) return err("I can't do that.");
    try {
      return await fn(payload);
    } catch (e) {
      console.error("[milkman] rpc failed", method, e);
      return err("Something went wrong on my end.");
    }
  };

  return { handle, methods: Object.keys(handlers), clear: () => setPending(null) };
}
