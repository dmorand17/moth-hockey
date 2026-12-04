# The Milkman agent

Read-only voice Q&A agent for the MOTH site, built with
[LiveKit Agents for Node.js](https://docs.livekit.io/reference/agents-js/). Separate package, outside the
Next.js build. Full design, cost controls and deploy steps: [`docs/MILKMAN.md`](../docs/MILKMAN.md).

The app's `/api/milkman/token` route (signed-in users only) dispatches this agent by name (`milkman`)
into a fresh room. The agent greets, listens with speech-to-text turn detection, and answers with tools
(`src/tools.ts`) that call the app's read-only `/api/milkman/tools/<name>` routes with a signed pass from
the dispatch metadata. It can also ask the person's open tab, over LiveKit RPC (`src/rpc.ts`), to open a page or to prepare a write (mark out, post to the board) that the tab runs as the signed-in user after a spoken yes heard by speech-to-text (`ConfirmGate`). It has no database key and no app secrets, and never writes itself. It leaves after 60 s idle or 4 min total.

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
| `MILKMAN_PERSONA_NAME` | `Junior Milkman` | What the assistant calls itself in the greeting and prompt. Ideas: Half & Half, Milk Duds, Skim, Cream of the Crop. |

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
lk agent create                      # first time (agent name: milkman); writes livekit.toml
lk agent deploy                      # later production changes (manual)
lk agent deploy --deployment staging # staging copy (also run by CI)
lk agent logs
```

Commit the `livekit.toml` that `lk agent create` writes (the GitHub Action needs the agent id, or
you can set the optional `LIVEKIT_MILKMAN_AGENT_ID` repo secret). Full design and env vars:
[`docs/MILKMAN.md`](../docs/MILKMAN.md).

### Staging (GitHub Action)

Pushes to the `staging` branch that touch `agent-milkman/` run
`.github/workflows/deploy-milkman-agent-staging.yml`, which installs the LiveKit CLI and runs
`lk agent deploy --deployment staging`. This needs the [Ship plan or higher](https://livekit.com/pricing).
Production deploys stay manual (`lk agent deploy` or `lk agent promote --deployment staging`).

One-time setup:

1. Run `lk agent create` in this directory and commit `livekit.toml` (or set `LIVEKIT_MILKMAN_AGENT_ID`).
2. Add GitHub repo secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`.
3. Set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel staging / Preview environment so the
   app's token route dispatches this deployment. Leave it unset in production.
   This is an app-side variable. Do not confuse it with `LIVEKIT_AGENT_DEPLOYMENT`, which LiveKit Cloud
   injects into the agent container (`staging` here, empty string in production).

Staging redeploys have no drain period: they immediately disconnect any active sessions.
