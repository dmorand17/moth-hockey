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
import { describeGame, nextGame, type MyGames } from "./availability";
import { addSub, setOwnStatus, setStatus, summary, type CheckInResult } from "./checkin";
import type { CheckInBridge } from "./checkin-registry";
import {
  MAX_WRITES_PER_SESSION,
  MILKMAN_RPC,
  PAGE_PATHS,
  PENDING_TTL_MS,
  parseBoardPost,
  parseCheckinAddSub,
  parseCheckinSet,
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
  /** The open check-in screen, if any (see checkin-registry). */
  checkIn?(): CheckInBridge | null;
  /** The signed-in person's linked player, for "mark me out" during check-in. */
  myPlayerId?: string | null;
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

  const OFF_SCREEN = "Open the game's check-in screen on the Score page first.";
  const checkIn = () => deps.checkIn?.() ?? null;
  // Check-in changes are unsaved ticks on the open screen: no spoken yes, no write cap.
  const applyCheckIn = (bridge: CheckInBridge, r: CheckInResult): RpcReply => {
    if (r.next) bridge.apply(r.next);
    return r.reply;
  };

  const navigate = async (payload: string): Promise<RpcReply> => {
    const input = parseNavigate(payload);
    if (!input) return err("I can show standings, schedule, stats, or the message board.");
    if (checkIn()?.dirty()) return err("Tap Start game first, or I'd lose your check-in changes.");
    deps.navigate(PAGE_PATHS[input.page]);
    return { ok: true, say: `Opened ${input.page === "board" ? "the message board" : input.page}.` };
  };

  const availabilityPrepare = async (payload: string): Promise<RpcReply> => {
    const input = parseMarkAvailability(payload);
    if (!input) return err("Tell me whether you want in or out.");
    // On the check-in screen, "mark me out" means your row in its list.
    const bridge = checkIn();
    if (bridge) return applyCheckIn(bridge, setOwnStatus(bridge.read(), deps.myPlayerId ?? null, input.status));
    if (input.laterGame) {
      return err("I can only change your next game. For a later game, use that game's page in the app.");
    }
    if (writes >= MAX_WRITES_PER_SESSION) return err("That's enough changes for one chat. Use the app for more.");
    const mine = await deps.listGames();
    if (!mine.ok) return err(mine.error);
    // A live game is skipped: the next game is the Account page's next scheduled
    // game. Only if there is nothing upcoming does a live game mean you're locked.
    if (mine.games.length === 0 && mine.live) {
      return err(
        `Your game${mine.live.opponent ? ` against ${mine.live.opponent}` : ""} has already started, so your availability is locked.`,
      );
    }
    const game = nextGame(mine.games);
    if (!game) return err("You don't have any upcoming games.");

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
        // Opening the board would throw away unsaved check-in ticks.
        if (!checkIn()?.dirty()) deps.navigate(PAGE_PATHS.board);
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

  const checkinRead = async (): Promise<RpcReply> => {
    const bridge = checkIn();
    return bridge ? { ok: true, say: summary(bridge.read()) } : err(OFF_SCREEN);
  };

  const checkinSet = async (payload: string): Promise<RpcReply> => {
    const bridge = checkIn();
    if (!bridge) return err(OFF_SCREEN);
    const input = parseCheckinSet(payload);
    if (!input) return err("Tell me who, and whether they're in or out.");
    return applyCheckIn(bridge, setStatus(bridge.read(), input));
  };

  const checkinAddSub = async (payload: string): Promise<RpcReply> => {
    const bridge = checkIn();
    if (!bridge) return err(OFF_SCREEN);
    const input = parseCheckinAddSub(payload);
    if (!input) return err("Who's the sub?");
    return applyCheckIn(bridge, addSub(bridge.read(), input));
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
    [MILKMAN_RPC.checkinRead]: checkinRead,
    [MILKMAN_RPC.checkinSet]: checkinSet,
    [MILKMAN_RPC.checkinAddSub]: checkinAddSub,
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
