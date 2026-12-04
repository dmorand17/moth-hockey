# Cost tracker (`/admin/costs`)

Admin-only page that estimates what the LiveKit voice agents and other AI calls
cost. Usage is **reported** by the agents/site, then priced from an editable
price table. Estimates are list prices; they ignore plan-included minutes and
Inference credits, so the real invoice is usually lower.

## Pieces

| Piece | Where |
| --- | --- |
| Tables `ai_usage_events`, `ai_price_table` (RLS: admin only) | `supabase/migrations/0033_ai_usage_costs.sql` |
| Cost math (`findPrice`, `estimateCostUsd`) | `lib/usage/cost.ts` |
| Ingest endpoint `POST /api/admin/usage/ingest` | `app/api/admin/usage/ingest/route.ts` |
| Auth (`USAGE_INGEST_TOKEN`, ≥32 chars, constant-time) / validation | `lib/usage/auth.ts`, `lib/usage/validate.ts` |
| Agent-side reporter (dependency-free, copy into agents) | `lib/usage/report.ts` |
| In-site recording (write-ups, AI SDK) | `lib/usage/record.ts`, `lib/usage/ai-sdk.ts` |
| Page, charts, price editor | `app/admin/costs/` |
| Optional LiveKit Analytics API panel | `lib/usage/livekit-analytics.ts` |

All days/months on the page are America/New_York.

## Env vars

| Var | Where | Purpose |
| --- | --- | --- |
| `USAGE_INGEST_TOKEN` | Vercel (app) **and** the agents' env | Shared secret, ≥32 random chars (`openssl rand -hex 32`). If unset/short the endpoint answers 503. |
| `USAGE_INGEST_URL` | agents' env | e.g. `https://<site>/api/admin/usage/ingest` |
| `SUPABASE_SECRET_KEY` | Vercel (already set) | Ingest writes with the service role. |
| `LIVEKIT_ANALYTICS_ENABLED` | Vercel, optional | `true` shows the "LiveKit reported" panel. |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_PROJECT_ID` | Vercel, optional | Server-side only; project id is `p_…` from the dashboard URL. |

## Ingest API

`POST /api/admin/usage/ingest` with `Authorization: Bearer $USAGE_INGEST_TOKEN`:

```json
{
  "source": "scorekeeper_agent",          // scorekeeper_agent | milkman | write_ups | other
  "session_id": "moth-game-<id>:<jobId>", // idempotency key: re-sending replaces rows
  "user_id": null, "game_id": "<uuid>",   // optional uuids
  "events": [
    { "model": "deepgram/nova-3", "metric": "stt_audio_seconds", "quantity": 42.5 },
    { "model": "livekit/agent-session", "metric": "agent_session_minutes", "quantity": 61.2 }
  ]
}
```

Metrics: `agent_session_minutes`, `stt_audio_seconds`, `llm_input_tokens`,
`llm_output_tokens`, `llm_cached_tokens`, `tts_characters`, `tts_audio_seconds`.
Cost = quantity × price in force on the day (`ai_price_table`, matched on the
`provider/model` id, falling back to the bare model name). An event may carry
`est_cost_usd` (exact provider cost); that wins. No price and no override →
the row is stored **unpriced** and flagged on the page.
Responses: 200 `{ok, inserted, unpriced}`, 400 invalid, 401 bad token, 413 too
large, 422 unknown user/game, 503 not configured. ≤100 events, ≤64 KB.

## LiveKit agents

LiveKit Agents JS exposes cumulative per-model usage as `session.usage.modelUsage`
(and the `voice.AgentSessionEventTypes.SessionUsageUpdated` event); the older
`UsageCollector` is deprecated. See
<https://docs.livekit.io/testing/observability/data/#session-usage>.

**Scorekeeper agent: wired.** `agent/src/usage.ts` is a copy of `lib/usage/report.ts`
(keep them in step). `agent/src/main.ts` adds a shutdown callback that reports
with `source: 'scorekeeper_agent'`, session id `<room name>:<job id>`, and the
`gameId` / `userId` from the dispatch metadata the token route sets
(`agent/src/dispatch.ts`). It only reports when the agent has both env vars:

1. Set `USAGE_INGEST_TOKEN` in Vercel (`just vercel-env USAGE_INGEST_TOKEN staging|prod`).
2. Set `USAGE_INGEST_URL` (`https://<site>/api/admin/usage/ingest`) and the same
   `USAGE_INGEST_TOKEN` as agent secrets (`lk agent --help` → secrets), then `just agent-deploy`.

**Milkman agent (#190): not wired yet.** Copy `lib/usage/report.ts` into it and
add the same callback with `source: 'milkman'` and the signed-in user's id:

```ts
import { reportSessionUsage } from './usage.ts';

const startedAt = Date.now();
ctx.addShutdownCallback(async () => {
  if (!process.env.USAGE_INGEST_URL || !process.env.USAGE_INGEST_TOKEN) return;
  await reportSessionUsage({
    url: process.env.USAGE_INGEST_URL,
    token: process.env.USAGE_INGEST_TOKEN,
    source: 'milkman',
    sessionId: `${ctx.room.name}:${ctx.job.id}`,
    userId,                                // the signed-in user's id from the token/participant metadata
    sessionMs: Date.now() - startedAt,     // billed as livekit/agent-session minutes
    modelUsage: session.usage.modelUsage,
  });
});
```

`reportSessionUsage` never throws and posts once at shutdown. For long sessions
that may crash, also call it from a `SessionUsageUpdated` handler (it is
idempotent per `session_id`). Inference reports ids such as
`deepgram/nova-3`, `openai/gpt-4.1-mini`, `cartesia/sonic-3`; those are the
seeded price keys. Sonic 3 is billed per character, so its `tts_audio_seconds`
rows are priced at $0 (`0034`). If a plugin reports a different name, add a price row for it.

## Other AI calls on the site

```ts
import { recordAiSdkUsage } from "@/lib/usage/record";
const r = await generateText({ model, prompt });
await recordAiSdkUsage({ source: "other", model: "openai/gpt-4.1-mini", usage: r.usage });
```

For raw calls use `recordUsage({ source, sessionId, events })`. Both are
best-effort (a tracking failure never fails the call). The write-ups
generator already records its OpenRouter cost (`source = write_ups`).

## Pricing sources (checked 2026-12-02)

From LiveKit's pricing (docs MCP `get_pricing_info`; <https://livekit.io/pricing>):

- Agent session minutes: $0.01/min beyond included minutes (Build 1,000/mo, Ship 5,000, Scale 50,000). Only hosted agents on LiveKit Cloud incur this; self-hosted agents don't.
- Inference STT, Deepgram Nova-3 (monolingual): $0.0048/min (Build/Ship) = $0.00008/s.
- Inference LLM per 1M tokens (input / cached / output): GPT-4.1 mini $0.40 / $0.10 / $1.60; GPT-4.1 $2.00 / $0.50 / $8.00; GPT-4.1 nano $0.10 / $0.03 / $0.40.
- Inference TTS, Cartesia Sonic 3: $50 per 1M characters (Build/Ship; Scale $37.50).
- Inference TTS, Fish Audio S2.1 Pro (the Milkman): $15 per 1M characters (all plans), checked 2026-12-03.
- Build plan includes $2.50 Inference credit (~50 min), which this tracker does not subtract.

## LiveKit usage API

LiveKit Cloud has an **Analytics API** (`https://cloud-api.livekit.io/api/project/<id>/sessions`,
<https://docs.livekit.io/deploy/admin/analytics-api/>), but it is **Scale plan only**, limited to the
last 7 days, and returns room sessions, connection minutes and bandwidth, not agent-session
minutes or Inference spend. The optional panel (flag `LIVEKIT_ANALYTICS_ENABLED`) shows those
numbers next to self-tracked agent minutes as a sanity check. Invoice-level numbers are only in the
dashboard's Billing page.
