# Cost tracker (`/admin/costs`)

`/admin/costs` is an admin-only page that estimates what the voice agents and other AI calls cost. Read this to turn on usage reporting, add a price, or record usage from new code.

The agents and the site report how much they used. The page prices that usage from an editable price table. Estimates use list prices and ignore plan-included minutes and Inference credits, so the real invoice is usually lower. All days and months on the page are in America/New_York time.

## Turn on usage reporting

1. Make a shared secret of at least 32 characters:

   ```bash
   openssl rand -hex 32
   ```

2. Add it to the app in Vercel, for each environment:

   ```bash
   just vercel-env USAGE_INGEST_TOKEN staging
   just vercel-env USAGE_INGEST_TOKEN prod
   ```

3. Give each agent the same token and the endpoint URL as LiveKit Cloud agent secrets (see `lk agent --help`):

   | Secret | Value |
   | --- | --- |
   | `USAGE_INGEST_TOKEN` | The same token as the app |
   | `USAGE_INGEST_URL` | `https://<site>/api/admin/usage/ingest` |

4. Redeploy the agents:

   ```bash
   just deploy-scorekeeper
   just deploy-milkman
   ```

An agent only reports when both secrets are set. To test locally, put both in `apps/agents/scorekeeper/.env.local` or `apps/agents/milkman/.env.local`, with the URL `http://127.0.0.1:3001/api/admin/usage/ingest` and the token from the app's `apps/web/.env.local`.

## Env vars

| Variable | Where | Purpose |
| --- | --- | --- |
| `USAGE_INGEST_TOKEN` | Vercel and both agents | Shared secret, at least 32 characters. If it's missing or too short, the endpoint returns 503. |
| `USAGE_INGEST_URL` | Both agents | `https://<site>/api/admin/usage/ingest` |
| `SUPABASE_SECRET_KEY` | Vercel (already set) | The endpoint writes with the service role. |
| `LIVEKIT_ANALYTICS_ENABLED` | Vercel, optional | `true` shows the "LiveKit reported" panel. |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_PROJECT_ID` | Vercel, optional | For that panel. Server only. The project ID is the `p_…` value in the LiveKit Cloud dashboard URL. |

## Add or change a price

Edit prices in the price editor on `/admin/costs`. Prices live in the `ai_price_table` table, keyed by model and unit, with the date each price takes effect.

Usage with no matching price is saved as **unpriced** and flagged on the page. When that happens, add a price row for the model and unit it shows.

How a cost is worked out:

- Cost = quantity × the price in effect on that day.
- The price is matched on the full `provider/model` id first, then on the bare model name.
- If an event carries its own `est_cost_usd` (an exact cost from the provider), that wins.

## What reports usage

| Source | Where | Session id |
| --- | --- | --- |
| `scorekeeper_agent` | `apps/agents/scorekeeper/src/moth_agent/main.py` | `<room name>:<job id>`, plus the game and user ids from the dispatch metadata |
| `milkman` | `apps/agents/milkman/src/milkman/main.py` | `<room name>:<job id>`, plus the signed-in user's id (no game) |
| `write_ups` | `lib/write-ups/generate.ts` | Records the exact OpenRouter cost |
| `other` | Anything else on the site | Your choice |

Both agents report once, when the session shuts down. They read cumulative per-model usage from LiveKit Agents (`session.usage.model_usage` in Python). See the [LiveKit session usage docs](https://docs.livekit.io/testing/observability/data/#session-usage). A report never raises an error. For long sessions that might crash, you can also report from a `SessionUsageUpdated` handler: resending the same `session_id` replaces the earlier rows.

The agents' reporters (`apps/agents/scorekeeper/src/moth_agent/usage.py`, `apps/agents/milkman/src/milkman/usage.py`) are Python ports of `lib/usage/report.ts`. Change all three together.

LiveKit Inference reports model ids such as `deepgram/nova-3`, `google/gemma-4-31b-it`, `cartesia/sonic-3` and `fishaudio/s2.1-pro`. These are the seeded price keys. Sonic 3 and Fish Audio are billed per character, so their `tts_audio_seconds` rows have a $0 price (migrations `0034` and `0035`). If a plugin reports a different name, add a price row for it.

## Record usage from site code

For an AI SDK call:

```ts
import { recordAiSdkUsage } from "@/lib/usage/record";

const r = await generateText({ model, prompt });
await recordAiSdkUsage({ source: "other", model: "openai/gpt-4.1-mini", usage: r.usage });
```

For anything else, use `recordUsage({ source, sessionId, events })` from the same file. Both are best effort: a tracking failure never fails the call.

## Ingest API

Agents send usage to `POST /api/admin/usage/ingest` with `Authorization: Bearer $USAGE_INGEST_TOKEN`:

```json
{
  "source": "scorekeeper_agent",
  "session_id": "moth-game-<id>:<jobId>",
  "user_id": null,
  "game_id": "<uuid>",
  "events": [
    { "model": "deepgram/nova-3", "metric": "stt_audio_seconds", "quantity": 42.5 },
    { "model": "livekit/agent-session", "metric": "agent_session_minutes", "quantity": 61.2 }
  ]
}
```

| Field | Notes |
| --- | --- |
| `source` | `scorekeeper_agent`, `milkman`, `write_ups` or `other` |
| `session_id` | Resending the same id replaces that session's rows. |
| `user_id`, `game_id` | Optional UUIDs |
| `events[].metric` | `agent_session_minutes`, `stt_audio_seconds`, `llm_input_tokens`, `llm_output_tokens`, `llm_cached_tokens`, `tts_characters`, `tts_audio_seconds` |
| `events[].est_cost_usd` | Optional exact cost. Overrides the price table. |

Limits: at most 100 events and 64 KB per request.

| Status | Meaning |
| --- | --- |
| 200 | `{ok, inserted, unpriced}` |
| 400 | Invalid JSON or payload |
| 401 | Wrong token |
| 413 | Body over 64 KB |
| 422 | Unknown `user_id` or `game_id` |
| 503 | `USAGE_INGEST_TOKEN` isn't set on the app |

## Code map

| Piece | Where |
| --- | --- |
| Tables `ai_usage_events`, `ai_price_table` (admin-only RLS) | `supabase/migrations/0033_ai_usage_costs.sql` |
| Cost math (`findPrice`, `estimateCostUsd`) | `lib/usage/cost.ts` |
| Ingest endpoint | `app/api/admin/usage/ingest/route.ts` |
| Token check and payload validation | `lib/usage/auth.ts`, `lib/usage/validate.ts` |
| Reporter (TypeScript reference) | `lib/usage/report.ts` |
| Site-side recording | `lib/usage/record.ts`, `lib/usage/ai-sdk.ts` |
| Page, charts, price editor | `app/admin/costs/` |
| Optional LiveKit Analytics panel | `lib/usage/livekit-analytics.ts` |

## Prices used (checked 2026-12-02)

From [LiveKit pricing](https://livekit.io/pricing):

| Item | Price |
| --- | --- |
| Agent session minutes | $0.01/min beyond included minutes (Build 1,000/mo, Ship 5,000, Scale 50,000). Only agents hosted on LiveKit Cloud pay this. |
| STT: Deepgram Nova-3 (one language) | $0.0048/min on Build/Ship, which is $0.00008/s |
| LLM: GPT-4.1 mini, per 1M tokens | $0.40 input, $0.10 cached, $1.60 output |
| LLM: GPT-4.1, per 1M tokens | $2.00 input, $0.50 cached, $8.00 output |
| LLM: GPT-4.1 nano, per 1M tokens | $0.10 input, $0.03 cached, $0.40 output |
| TTS: Cartesia Sonic 3 (scorekeeper) | $50 per 1M characters on Build/Ship, $37.50 on Scale |
| TTS: Fish Audio S2.1 Pro (Milkman) | $15 per 1M characters on all plans (checked 2026-12-03) |

The Build plan includes a $2.50 Inference credit (about 50 minutes). The tracker doesn't subtract it.

## LiveKit's own numbers

LiveKit Cloud has an [Analytics API](https://docs.livekit.io/deploy/admin/analytics-api/) (`https://cloud-api.livekit.io/api/project/<id>/sessions`). It's limited:

- Scale plan only.
- Last 7 days only.
- It returns room sessions, connection minutes and bandwidth, not agent-session minutes or Inference spend.

The optional "LiveKit reported" panel (`LIVEKIT_ANALYTICS_ENABLED=true`) shows these numbers next to the tracked agent minutes as a sanity check. Invoice totals are only on the Billing page of the LiveKit Cloud dashboard.
