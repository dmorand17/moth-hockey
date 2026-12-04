import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDispatchMetadata } from './dispatch.ts';
import { reportSessionUsage } from './usage.ts';

const GAME = '9f79815c-89c0-453b-8187-da42399495dd';
const USER = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';

test('dispatch metadata gives the game and user ids', () => {
  assert.deepEqual(parseDispatchMetadata(JSON.stringify({ gameId: GAME, userId: USER })), { gameId: GAME, userId: USER });
});

test('bad dispatch metadata gives nulls instead of throwing', () => {
  const none = { gameId: null, userId: null };
  assert.deepEqual(parseDispatchMetadata(undefined), none);
  assert.deepEqual(parseDispatchMetadata(''), none);
  assert.deepEqual(parseDispatchMetadata('not json'), none);
  assert.deepEqual(parseDispatchMetadata('null'), none);
  assert.deepEqual(parseDispatchMetadata(JSON.stringify({ gameId: 'moth-game-1', userId: 7 })), none);
});

test('a session posts its model usage and agent minutes to the ingest URL', async () => {
  let sent: { url: string; auth: string; body: any } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent = { url, auth: (init.headers as Record<string, string>).authorization, body: JSON.parse(String(init.body)) };
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  const res = await reportSessionUsage({
    url: 'https://example.test/api/admin/usage/ingest',
    token: 't'.repeat(32),
    source: 'scorekeeper_agent',
    sessionId: 'moth-game-x:job-1',
    gameId: GAME,
    userId: USER,
    sessionMs: 120_000,
    modelUsage: [{ type: 'stt_usage', provider: 'deepgram', model: 'nova-3', audioDurationMs: 4_500 }],
    fetchImpl,
  });
  assert.deepEqual(res, { ok: true, status: 200 });
  assert.equal(sent?.auth, `Bearer ${'t'.repeat(32)}`);
  assert.equal(sent?.body.game_id, GAME);
  assert.deepEqual(
    sent?.body.events.map((e: { model: string; metric: string; quantity: number }) => [e.model, e.metric, e.quantity]),
    [
      ['deepgram/nova-3', 'stt_audio_seconds', 4.5],
      ['livekit/agent-session', 'agent_session_minutes', 2],
    ],
  );
});
