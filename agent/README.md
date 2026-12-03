# MOTH voice scorekeeper agent

Push-to-talk voice agent for the MOTH live scorekeeper, built with
[LiveKit Agents for Node.js](https://docs.livekit.io/reference/agents-js/). It is its own package,
outside the Next.js build, and runs on LiveKit Cloud or any container host (for example k3s).

How it works: the app's `/api/voice/token` route dispatches this agent by name into the room
`moth-game-<gameId>`. The agent waits for the scorekeeper, reads the rosters over RPC, and keeps its
audio input off. The scorekeeper tab calls `start_turn` on press and `end_turn` on release
([manual turn control](https://docs.livekit.io/agents/logic/turns/#manual)). Each tool
(`src/tools.ts`) is an RPC back to the tab, which runs the app's normal server actions. The agent has
no database access and no app secrets.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | | Injected by LiveKit Cloud. Set them yourself for local dev or k3s. |
| `LIVEKIT_AGENT_NAME` | `moth-scorekeeper` | Must match the app's `LIVEKIT_AGENT_NAME`. |
| `VOICE_STT_MODEL` | `deepgram/nova-3` | LiveKit Inference model string. Player names are sent as keyterms. |
| `VOICE_STT_LANGUAGE` | `en` | |
| `VOICE_LLM_MODEL` | `openai/gpt-4.1-mini` | Small model with reliable tool calls. |
| `VOICE_TTS_MODEL` | `cartesia/sonic-3` | |
| `VOICE_TTS_VOICE` | `9626c31c-bec5-4cca-baa8-f8ba9e84c8bc` | Voice id for the TTS model. |
| `VOICE_NOISE_CANCELLATION` | `1` | ai-coustics enhancement on the scorekeeper's audio. `0` turns it off. |

The defaults use [LiveKit Inference](https://docs.livekit.io/agents/models/), so no provider keys are
needed. The free Build plan includes $2.50 of Inference credit. Audio is only processed while the
button is held, which keeps usage low, but heavy use will need credit or your own keys. To use your
own provider keys, install the provider plugin (for example `@livekit/agents-plugin-deepgram`), pass
its STT/LLM/TTS objects in `src/main.ts` instead of `inference.*`, and add the key as a secret.

## Local development

Requires Node.js 24+ and pnpm 10+.

```bash
cd agent
pnpm install
cp .env.example .env.local   # fill in LIVEKIT_URL / API key / secret
pnpm dev                     # connects to your LiveKit project and waits for dispatches
pnpm typecheck && pnpm test
```

Run the app with `NEXT_PUBLIC_VOICE_SCOREKEEPER=1` and the same LiveKit project vars, start a game,
and tap JOIN VOICE.

## Deploy to LiveKit Cloud

Uses the [LiveKit CLI](https://docs.livekit.io/intro/basics/cli/) and the
[Dockerfile](https://docs.livekit.io/deploy/agents/builds/) in this folder.

```bash
cd agent
lk cloud auth                 # link the CLI to your LiveKit Cloud project
lk agent create               # first time: registers the agent, writes livekit.toml, builds, deploys
lk agent deploy               # later production changes (manual)
lk agent deploy --deployment staging   # staging copy (also run by CI)
lk agent logs                 # tail logs
```

Commit the `livekit.toml` that `lk agent create` writes (the GitHub Action needs the agent id, or
you can set the optional `LIVEKIT_VOICE_AGENT_ID` repo secret). Set optional overrides (for example
`VOICE_LLM_MODEL`) as agent secrets with the CLI's secrets commands (see `lk agent --help`). Do not set the three `LIVEKIT_*`
variables there; LiveKit Cloud injects them.

### Staging (GitHub Action)

Pushes to the `staging` branch that touch `agent/` run
`.github/workflows/deploy-voice-agent-staging.yml`, which installs the LiveKit CLI and runs
`lk agent deploy --deployment staging`. This needs the [Ship plan or higher](https://livekit.com/pricing).
Production deploys stay manual (`lk agent deploy` or `lk agent promote --deployment staging`).

One-time setup:

1. Run `lk agent create` in this directory and commit `livekit.toml` (or set `LIVEKIT_VOICE_AGENT_ID`).
2. Add GitHub repo secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`.
3. Set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel staging / Preview environment so the
   app's token route dispatches this deployment. Leave it unset in production.
   This is an app-side variable. Do not confuse it with `LIVEKIT_AGENT_DEPLOYMENT`, which LiveKit Cloud
   injects into the agent container (`staging` here, empty string in production).

Staging redeploys have no drain period: they immediately disconnect any active sessions.

## Self-host (k3s)

Build the image from this folder (`docker build -t moth-voice-agent agent/`) and run it with the three
`LIVEKIT_*` variables from a Secret. It needs outbound internet only. Note that self-hosted agents
count against WebRTC minutes, and some Inference features (turn detection, interruption) are free only
when hosted on LiveKit Cloud. This agent uses manual turns, so that does not apply.
