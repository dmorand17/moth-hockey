import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ToolResult } from '@livekit/agents';
import { buildInstructions, keytermsFrom } from './instructions.ts';
import { WRITE_ACK, createTools, replyFromTool } from './tools.ts';

const EXPECTED = [
  'get_game_state',
  'record_goal',
  'record_penalty',
  'start_period',
  'advance_period',
  'pause_clock',
  'resume_clock',
  'set_clock',
  'undo_last_event',
  'mark_out',
  'add_sub',
];

test('exposes exactly the MVP tools', () => {
  const tools = createTools(async () => '{}');
  assert.deepEqual(
    tools.map((t) => t.name),
    EXPECTED,
  );
});

test('each write tool forwards args and speaks a short hockey ack without an LLM reply', async () => {
  const calls: [string, unknown][] = [];
  const spoken: string[] = [];
  const tools = createTools(async (tool, args) => {
    calls.push([tool, args]);
    return JSON.stringify({ ok: true, say: 'Blue goal, 12 Morand. Blue 2, Yellow 1.' });
  });
  const goal = tools.find((t) => t.name === 'record_goal')!;
  const args = { team: 'Blue', scorer: '12', assists: ['7', '22'] };
  const ctx = { session: { say: (t: string) => spoken.push(t) } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = await (goal.execute as any)(args, { ctx });
  assert.ok(out instanceof ToolResult);
  assert.equal(out.replyRequired, false);
  assert.equal(spoken[0], WRITE_ACK.record_goal);
  assert.deepEqual(calls, [['record_goal', args]]);
});

test('replyFromTool speaks the question or error and skips the LLM', () => {
  const spoken: string[] = [];
  const speech = { say: (t: string) => spoken.push(t) };
  const ask = replyFromTool(JSON.stringify({ ok: false, ask: 'Which Smith?' }), 'Logged.', speech);
  assert.ok(ask instanceof ToolResult);
  assert.equal(ask.replyRequired, false);
  assert.deepEqual(spoken, ['Which Smith?']);
  spoken.length = 0;
  const err = replyFromTool(JSON.stringify({ ok: false, error: 'Game is final; not editable.' }), 'Logged.', speech);
  assert.ok(err instanceof ToolResult);
  assert.equal((err as ToolResult).replyRequired, false);
  assert.deepEqual(spoken, ['Game is final; not editable.']);
});

test('get_game_state stays a plain result so the LLM can answer', async () => {
  const tools = createTools(async () => JSON.stringify({ ok: true, say: '', data: { clock: '8:41' } }));
  const tool = tools.find((t) => t.name === 'get_game_state')!;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = await (tool.execute as any)({}, {});
  assert.equal(typeof out, 'string');
  assert.equal(JSON.parse(out as string).data.clock, '8:41');
});

test('instructions and keyterms carry the rosters', () => {
  const state = {
    home: { name: 'Blue', score: 0, roster: [{ name: 'Doug Morand', number: 12, position: 'forward' }] },
    away: { name: 'Yellow', score: 0, roster: [{ name: 'Sammy Goldfinger', number: null, position: 'forward' }] },
    period: 'first period',
    clock: '17:00',
  };
  const text = buildInstructions(state);
  assert.match(text, /Blue \(home\): 12 Doug Morand/);
  assert.match(text, /Yellow \(away\): Sammy Goldfinger/);
  assert.match(text, /short call like a rink scorekeeper/);
  assert.ok(keytermsFrom(state).includes('Goldfinger'));
  // Command words lead the list so the 100-term cap never drops them.
  assert.deepEqual(keytermsFrom(state).slice(0, 2), ['goal', 'penalty']);
  assert.match(text, /mishears "goal"/);
});

test('instructions keep "Say again?" for unclear speech only', () => {
  const text = buildInstructions(null);
  assert.match(text, /can't do that by voice and to use the screen/);
  assert.match(text, /I only keep score\./);
  assert.match(text, /Only if the turn is empty or you could not make out the words, say "Say again\?"/);
  assert.doesNotMatch(text, /not about scorekeeping, say "Say again\?"/);
});
