import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ConfirmGate, isAffirmative, makeBrowserCall, MILKMAN_RPC, type BrowserCall, type RpcReply } from './rpc.ts';
import { BROWSER_TOOL_DEFS, createTools, runBrowserTool } from './tools.ts';
import { buildInstructions, greeting } from './instructions.ts';
import { DEFAULT_PERSONA_NAME } from './config.ts';

test('method names match the app contract', () => {
  const app = readFileSync(new URL('../../lib/milkman/rpc.ts', import.meta.url), 'utf8');
  const block = app.match(/MILKMAN_RPC = \{([^}]+)\}/)?.[1] ?? '';
  const names = [...block.matchAll(/"(milkman\.[a-z.]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(Object.values(MILKMAN_RPC).sort(), names);
});

test('isAffirmative accepts short yeses only', () => {
  for (const t of ['Yes', 'yeah', 'Yep, go ahead', 'yes please.', 'Sure!', 'Post it', 'okay', 'that\'s right']) assert.equal(isAffirmative(t), true, t);
  for (const t of ['', 'no', 'yes but change it to tomorrow', 'yes the giants game not that one', 'cancel', 'wait', 'what', 'um maybe', 'no yes']) assert.equal(isAffirmative(t), false, t);
});

test('ConfirmGate needs a yes heard after arming', () => {
  const g = new ConfirmGate();
  assert.equal(g.takeConfirmed(), null);
  g.arm('a');
  assert.equal(g.takeConfirmed(), null, 'no answer yet');
  g.onUserTranscript('yes');
  assert.equal(g.takeConfirmed(), 'a');
  assert.equal(g.takeConfirmed(), null, 'single use');
});

test('ConfirmGate: a non-yes disarms, and a later yes does not revive it', () => {
  const g = new ConfirmGate();
  g.arm('a');
  g.onUserTranscript('actually make it Thursday');
  g.onUserTranscript('yes');
  assert.equal(g.takeConfirmed(), null);
  g.arm('b');
  g.clear();
  g.onUserTranscript('yes');
  assert.equal(g.takeConfirmed(), null);
});

function fakeBrowser(replies: Record<string, RpcReply>) {
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const call: BrowserCall = async (method, payload) => {
    calls.push({ method, payload });
    return replies[method] ?? { ok: false, error: 'no reply' };
  };
  return { call, calls };
}

test('mark_me_out prepares, arms the gate, and cannot be confirmed without a spoken yes', async () => {
  const b = fakeBrowser({
    [MILKMAN_RPC.markOutPrepare]: { ok: true, say: 'Mark you out for tonight at 8:20 PM against Giants.', pendingId: 'p1' },
    [MILKMAN_RPC.confirm]: { ok: true, say: "Done. You're out." },
  });
  const gate = new ConfirmGate();
  const prepared = await runBrowserTool('mark_me_out', { game: 'current' }, b.call, gate);
  assert.match(prepared, /^CONFIRM: Mark you out/);
  assert.deepEqual(b.calls[0].payload, { game: 'current', when: null });

  // The model tries to confirm in the same turn: refused, nothing sent to the tab.
  assert.match(await runBrowserTool('confirm_action', {}, b.call, gate), /^NOT CONFIRMED/);
  assert.equal(b.calls.length, 1);

  gate.onUserTranscript('yes');
  assert.equal(await runBrowserTool('confirm_action', {}, b.call, gate), "Done. You're out.");
  assert.deepEqual(b.calls[1], { method: MILKMAN_RPC.confirm, payload: { pendingId: 'p1' } });
  // Replay is refused.
  assert.match(await runBrowserTool('confirm_action', {}, b.call, gate), /^NOT CONFIRMED/);
});

test('post_to_board relays the exact text and needs a yes', async () => {
  const b = fakeBrowser({ [MILKMAN_RPC.boardPrepare]: { ok: true, say: 'Good game boys', pendingId: 'p2' } });
  const gate = new ConfirmGate();
  const out = await runBrowserTool('post_to_board', { message: 'Good game boys' }, b.call, gate);
  assert.match(out, /"Good game boys"/);
  assert.deepEqual(b.calls[0].payload, { body: 'Good game boys' });
  gate.onUserTranscript('no wait, add a thanks');
  assert.match(await runBrowserTool('confirm_action', {}, b.call, gate), /^NOT CONFIRMED/);
});

test('asks and errors from the tab are relayed, and a new prepare drops the old gate', async () => {
  const b = fakeBrowser({
    [MILKMAN_RPC.markOutPrepare]: { ok: false, ask: 'Which game: Dec 11 or Dec 18?' },
    [MILKMAN_RPC.boardPrepare]: { ok: false, error: 'Only linked players can post to the board.' },
  });
  const gate = new ConfirmGate();
  gate.arm('old');
  assert.equal(await runBrowserTool('mark_me_out', { game: 'future' }, b.call, gate), 'ASK: Which game: Dec 11 or Dec 18?');
  gate.onUserTranscript('yes');
  assert.equal(gate.takeConfirmed(), null);
  assert.equal(await runBrowserTool('post_to_board', { message: 'hi' }, b.call, gate), 'Only linked players can post to the board.');
});

test('show_page and cancel_action go through the tab', async () => {
  const b = fakeBrowser({ [MILKMAN_RPC.navigate]: { ok: true, say: 'Opened standings.' }, [MILKMAN_RPC.cancel]: { ok: true, say: 'Cancelled.' } });
  const gate = new ConfirmGate();
  assert.equal(await runBrowserTool('show_page', { page: 'standings' }, b.call, gate), 'Opened standings.');
  assert.deepEqual(b.calls[0], { method: MILKMAN_RPC.navigate, payload: { page: 'standings' } });
  gate.arm('x');
  assert.equal(await runBrowserTool('cancel_action', {}, b.call, gate), 'Cancelled.');
  gate.onUserTranscript('yes');
  assert.equal(gate.takeConfirmed(), null);
});

test('makeBrowserCall sends JSON to the tab and survives failures', async () => {
  let seen: { destinationIdentity: string; method: string; payload: string; responseTimeout?: number } | undefined;
  const ok = makeBrowserCall({ performRpc: async (p) => ((seen = p), JSON.stringify({ ok: true, say: 'hi' })) }, 'fan-1', 5000);
  assert.deepEqual(await ok(MILKMAN_RPC.navigate, { page: 'stats' }), { ok: true, say: 'hi' });
  assert.deepEqual(seen, { destinationIdentity: 'fan-1', method: 'milkman.navigate', payload: '{"page":"stats"}', responseTimeout: 5000 });
  const down = makeBrowserCall({ performRpc: async () => { throw new Error('gone'); } }, 'fan-1');
  assert.match(((await down('x', {})) as { error: string }).error, /couldn't reach your browser tab/);
  const junk = makeBrowserCall({ performRpc: async () => 'not json' }, 'fan-1');
  assert.equal((await junk('x', {})).ok, false);
});

test('createTools exposes the browser tools only when a bridge is given', () => {
  const noop = async () => '';
  assert.equal('mark_me_out' in createTools(noop), false);
  const withBridge = createTools(noop, { call: async () => ({ ok: true, say: '' }), gate: new ConfirmGate() });
  assert.deepEqual(Object.keys(BROWSER_TOOL_DEFS).filter((k) => !(k in withBridge)), []);
  assert.ok('standings' in withBridge);
});

test('persona name shows up in the greeting and the prompt, and defaults to Junior Milkman', () => {
  assert.equal(DEFAULT_PERSONA_NAME, 'Junior Milkman');
  assert.match(greeting({ playerName: 'Doug Morand' }), /^Hey Doug, Junior Milkman here/);
  assert.match(greeting({ playerName: 'Doug Morand' }, 'Skim'), /^Hey Doug, Skim here/);
  assert.match(greeting({ playerName: null }, 'Half & Half'), /^Half & Half here/);
  const prompt = buildInstructions({ playerName: 'Doug Morand' }, new Date('2026-12-04T15:00:00Z'), 'Milk Duds');
  assert.match(prompt, /You are Milk Duds/);
  assert.match(prompt, /it is Milk Duds/);
});

test('greeting names every area and stays around ten seconds spoken', () => {
  const g = greeting({ playerName: 'Doug Morand' });
  for (const w of ['standings', 'schedule', 'stats', 'rosters', 'mark you out', 'board']) assert.match(g, new RegExp(w));
  // ~2.7 words per second of TTS: 10 s is about 27 words.
  assert.ok(g.split(/\s+/).length <= 30, `${g.split(/\s+/).length} words`);
  // Unlinked members can't write, so the greeting doesn't offer it.
  const anon = greeting({ playerName: null });
  assert.doesNotMatch(anon, /mark you out|board/);
});

test('prompt: asks current vs future, requires read-back and yes, limits writes', () => {
  const p = buildInstructions({ playerName: 'Doug Morand' }, new Date('2026-12-04T15:00:00Z'));
  assert.match(p, /Is that the current game or a future game\?/);
  assert.match(p, /read the message back word for word/i);
  assert.match(p, /Only after they clearly say yes/);
  assert.match(p, /cannot edit or delete posts/);
  assert.match(buildInstructions({ playerName: null }, new Date()), /cannot be marked out of games or post/);
});
