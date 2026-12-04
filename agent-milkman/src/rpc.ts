// The agent's side of the bridge into the person's open browser tab (see
// lib/milkman/rpc.ts in the app, which owns the contract). The agent can ask the
// tab to open a page, or to prepare a write; the tab runs the write as the
// signed-in user. The agent never writes anything itself.
// Docs: https://docs.livekit.io/transport/data/rpc/

export const MILKMAN_RPC = {
  navigate: 'milkman.navigate',
  markOutPrepare: 'milkman.markout.prepare',
  boardPrepare: 'milkman.board.prepare',
  confirm: 'milkman.confirm',
  cancel: 'milkman.cancel',
} as const;

export type RpcReply =
  | { ok: true; say: string; pendingId?: string }
  | { ok: false; ask: string }
  | { ok: false; error: string };

/** Calls one RPC method on the person's tab and returns its parsed reply. */
export type BrowserCall = (method: string, payload: Record<string, unknown>) => Promise<RpcReply>;

type Rpcer = { performRpc(p: { destinationIdentity: string; method: string; payload: string; responseTimeout?: number }): Promise<string> };

const UNREACHABLE: RpcReply = { ok: false, error: "I couldn't reach your browser tab. Is it still open?" };

export function makeBrowserCall(local: Rpcer, identity: string, timeoutMs = 15_000): BrowserCall {
  return async (method, payload) => {
    try {
      const raw = await local.performRpc({ destinationIdentity: identity, method, payload: JSON.stringify(payload), responseTimeout: timeoutMs });
      const r = JSON.parse(raw) as RpcReply;
      if (r && typeof r === 'object' && typeof r.ok === 'boolean') return r;
      return UNREACHABLE;
    } catch (e) {
      console.error(`[milkman] rpc ${method} failed`, e);
      return UNREACHABLE;
    }
  };
}

const YES =
  /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|correct|confirm|confirmed|affirmative|absolutely|definitely|please|do it|go ahead|go for it|post it|send it|that's right|that is right|sounds good|mark me out|mark it)\b[\s,.!]*)+$/;

/** True only when the whole utterance is a short yes. "Yes but change it" is not a yes. */
export function isAffirmative(text: string): boolean {
  const t = text.toLowerCase().replace(/[^a-z' ,.!]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 6) return false;
  return YES.test(t);
}

/**
 * Code-level guard for writes. The model cannot confirm a prepared write by
 * itself: after `arm()`, the NEXT final thing the person says must be a clear
 * yes, heard by speech-to-text, before `takeConfirmed()` hands back the id.
 * Any other reply disarms it, so a changed mind or an edit needs a new prepare.
 */
export class ConfirmGate {
  private armed: { id: string; decision: 'waiting' | 'yes' } | null = null;

  arm(id: string): void {
    this.armed = { id, decision: 'waiting' };
  }

  clear(): void {
    this.armed = null;
  }

  /** Feed every FINAL user transcript made after the read-back. */
  onUserTranscript(text: string): void {
    if (!this.armed || this.armed.decision !== 'waiting') return;
    if (isAffirmative(text)) this.armed.decision = 'yes';
    else this.armed = null;
  }

  /** The pending id once the person has said yes. Single use. */
  takeConfirmed(): string | null {
    if (this.armed?.decision !== 'yes') return null;
    const id = this.armed.id;
    this.armed = null;
    return id;
  }
}
