# The Milkman agent

Read-only voice Q&A agent for the MOTH site, built with
[LiveKit Agents for Node.js](https://docs.livekit.io/reference/agents-js/). Separate package, outside the
Next.js build. Full design, cost controls and deploy steps: [`docs/MILKMAN.md`](../docs/MILKMAN.md).

The app's `/api/milkman/token` route (signed-in users only) dispatches this agent by name (`milkman`)
into a fresh room. The agent greets, listens with speech-to-text turn detection, and answers with tools
(`src/tools.ts`) that call the app's read-only `/api/milkman/tools/<name>` routes with a signed pass from
the dispatch metadata. It has no database key and no app secrets. It leaves after 60 s idle or 4 min total.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | | Injected by LiveKit Cloud. Set them yourself for local dev. |
| `MILKMAN_AGENT_NAME` | `milkman` | Must match the app. |
| `MILKMAN_STT_MODEL` / `MILKMAN_STT_LANGUAGE` | `deepgram/nova-3` / `en` | LiveKit Inference model string. |
| `MILKMAN_LLM_MODEL` | `openai/gpt-4.1-mini` | |
| `MILKMAN_TTS_MODEL` / `MILKMAN_TTS_VOICE` | `cartesia/sonic-3` / a Cartesia voice id | |
| `MILKMAN_IDLE_SECONDS` | `60` | Leave after this long with nobody talking. |
| `MILKMAN_MAX_SECONDS` | `240` | Hard cap per session. |
| `MILKMAN_TOOL_TIMEOUT_MS` | `8000` | Timeout for each data-route call. |

## Local development (Node 24+, pnpm 10+)

```bash
cd agent-milkman
pnpm install
cp .env.example .env.local   # LIVEKIT_URL / key / secret
pnpm dev
pnpm typecheck && pnpm test
```

## Deploy to LiveKit Cloud

```bash
lk cloud auth
lk agent create     # first time (agent name: milkman)
lk agent deploy     # later
lk agent logs
```
