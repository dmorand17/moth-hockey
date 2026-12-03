import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInstructions, keytermsFrom } from './instructions.ts';
import { createTools } from './tools.ts';

const EXPECTED = [
  'get_game_state',
  'record_goal',
  'record_penalty',
  'start_period',
  'advance_period',
  'pause_clock',
  'resume_clock',
  'undo_last_event',
];

test('exposes exactly the MVP tools', () => {
  const tools = createTools(async () => '{}');
  assert.deepEqual(
    tools.map((t) => t.name),
    EXPECTED,
  );
});

test('each tool forwards its name and args to the scorekeeper tab unchanged', async () => {
  const calls: [string, unknown][] = [];
  const tools = createTools(async (tool, args) => {
    calls.push([tool, args]);
    return JSON.stringify({ ok: true, say: 'done' });
  });
  const goal = tools.find((t) => t.name === 'record_goal')!;
  const args = { team: 'Blue', scorer: '12', assists: ['7', '22'] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = await (goal.execute as any)(args, {});
  assert.equal(out, JSON.stringify({ ok: true, say: 'done' }));
  assert.deepEqual(calls, [['record_goal', args]]);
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
  assert.ok(keytermsFrom(state).includes('Goldfinger'));
});
