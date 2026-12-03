import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callTool, TOOL_DEFS, type Fetcher } from './tools.ts';
import { parseMetadata } from './metadata.ts';
import { buildInstructions, greeting } from './instructions.ts';

const meta = { toolsUrl: 'https://site.test/api/milkman/tools', toolPass: 'pass123' };
const reply = (body: unknown, status = 200): Fetcher => (async () => new Response(JSON.stringify(body), { status })) as Fetcher;

test('callTool posts args with the bearer pass and returns the summary', async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  const f: Fetcher = (async (url: string, init?: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ ok: true, summary: 'Giants play tomorrow at 8.' }));
  }) as Fetcher;
  assert.equal(await callTool(meta, 'next_game', { team: 'giants' }, 1000, f), 'Giants play tomorrow at 8.');
  assert.equal(seen?.url, 'https://site.test/api/milkman/tools/next_game');
  assert.equal((seen?.init?.headers as Record<string, string>).Authorization, 'Bearer pass123');
  assert.equal(seen?.init?.body, '{"team":"giants"}');
});

test('callTool relays clarifying questions and errors', async () => {
  assert.equal(await callTool(meta, 'next_game', {}, 1000, reply({ ok: false, ask: 'Which team?' })), 'ASK: Which team?');
  assert.equal(await callTool(meta, 'x', {}, 1000, reply({ ok: false, error: 'Unauthorized.' }, 401)), 'Unauthorized.');
});

test('callTool survives network failures', async () => {
  const boom: Fetcher = (async () => { throw new Error('down'); }) as Fetcher;
  assert.match(await callTool(meta, 'standings', {}, 1000, boom), /couldn't look that up/);
});

test('parseMetadata accepts the app payload and rejects junk', () => {
  const ok = parseMetadata(JSON.stringify({ userId: 'u', playerId: null, playerName: null, toolPass: 'p', toolsUrl: 'https://a.test/api/milkman/tools/' }));
  assert.deepEqual(ok, { userId: 'u', playerId: null, playerName: null, toolPass: 'p', toolsUrl: 'https://a.test/api/milkman/tools' });
  assert.equal(parseMetadata(undefined), null);
  assert.equal(parseMetadata('not json'), null);
  assert.equal(parseMetadata(JSON.stringify({ userId: 'u', toolPass: 'p', toolsUrl: 'ftp://x' })), null);
  assert.equal(parseMetadata(JSON.stringify({ toolPass: 'p', toolsUrl: 'https://x' })), null);
});

test('instructions branch on whether the user is linked to a player', () => {
  const now = new Date('2026-12-02T15:00:00Z');
  assert.match(buildInstructions({ playerName: 'Doug Morand' }, now), /Doug Morand.*linked to a player/s);
  assert.match(buildInstructions({ playerName: null }, now), /not linked to a player.*ask which team or player/s);
  assert.match(buildInstructions({ playerName: null }, now), /Wednesday, December 2 at 10:00 AM Eastern time/);
  assert.equal(greeting({ playerName: 'Doug Morand' }), 'Hey Doug, Milkman here. What do you want to know?');
  assert.equal(greeting({ playerName: null }), 'Milkman here. What do you want to know?');
});

test('tool names match the app\'s TOOL_NAMES', () => {
  const app = readFileSync(new URL('../../lib/milkman/tools.ts', import.meta.url), 'utf8');
  const block = app.match(/TOOL_NAMES = \[([^\]]+)\]/)?.[1] ?? '';
  const names = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(Object.keys(TOOL_DEFS).sort(), names);
});
