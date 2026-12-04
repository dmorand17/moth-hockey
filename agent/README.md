# MOTH voice scorekeeper agent

Push-to-talk voice agent for the MOTH live scorekeeper, built with
[LiveKit Agents for Python](https://docs.livekit.io/agents/) (uv project, Python 3.13). It is its own project,
outside the Next.js build, and runs on LiveKit Cloud or any container host (for example k3s).

How it works: the app's `/api/voice/token` route dispatches this agent by name into the room
`moth-game-<gameId>-<session>`. The agent waits for the scorekeeper, reads the rosters over RPC, and keeps its
audio input off. The scorekeeper tab calls `start_turn` on press and `end_turn` on release
([manual turn control](https://docs.livekit.io/agents/logic/turns/#manual)). Each tool
(`src/moth_agent/tools.py`) is an RPC back to the tab, which runs the app's normal server actions. The agent also
sends each finished line of the conversation to the tab (`moth.log`), which saves it with every tool
call to the game's admin-only voice log. Lineup changes by voice: `mark_out`, `mark_in` (a rostered player back
in) and `add_sub`. Any other lineup request ("pull up the lineup", "edit the lineup") calls `show_lineup`,
which opens the lineup sheet on the scorekeeper's screen. The tab also opens the sheet for every lineup change, so the
scorekeeper sees it land. The agent has no database access. Its only app secret is the
optional cost-tracker token: at shutdown it posts the session's usage to the app (`src/moth_agent/usage.py`, see
[`docs/COSTS.md`](../docs/COSTS.md)).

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
| `USAGE_INGEST_URL` | | Cost tracker endpoint, e.g. `https://<site>/api/admin/usage/ingest`. |
| `USAGE_INGEST_TOKEN` | | Same value as the app's `USAGE_INGEST_TOKEN`. Usage is reported only when both are set. |

The defaults use [LiveKit Inference](https://docs.livekit.io/agents/models/), so no provider keys are
needed. The free Build plan includes $2.50 of Inference credit. Audio is only processed while the
button is held, which keeps usage low, but heavy use will need credit or your own keys. To use your
own provider keys, add the provider plugin (for example `uv add livekit-plugins-deepgram`), pass
its STT/LLM/TTS objects in `src/moth_agent/main.py` instead of `inference.*`, and add the key as a secret.

## Local development

Requires [uv](https://docs.astral.sh/uv/) (it installs Python 3.13 for you).

```bash
cd agent
uv sync
cp .env.example .env.local                 # fill in LIVEKIT_URL / API key / secret
uv run python -m moth_agent.main dev       # connects to your LiveKit project and waits for dispatches
uv run ruff check && uv run pytest         # unit tests (no network)
uv run pytest -m llm                       # turn tests against LiveKit Inference (needs .env.local)
```

The same commands are `just install-scorekeeper`, `just dev-scorekeeper` and `just test-scorekeeper` from the repo root.

Run the app with `NEXT_PUBLIC_VOICE_SCOREKEEPER=1` and the same LiveKit project vars, start a game,
and tap **Start** under **Use your voice**.

## Deploy to LiveKit Cloud

Uses the [LiveKit CLI](https://docs.livekit.io/intro/basics/cli/) and the
[Dockerfile](https://docs.livekit.io/deploy/agents/builds/) in this folder.

```bash
cd agent
lk cloud auth                 # link the CLI to your LiveKit Cloud project
lk agent create               # first time: registers the agent, writes livekit.toml, builds, deploys
lk agent deploy               # later changes
lk agent logs                 # tail logs
```

Commit the `livekit.toml` that `lk agent create` writes. Set `USAGE_INGEST_URL`, `USAGE_INGEST_TOKEN` and any optional overrides (for example
`VOICE_LLM_MODEL`) as agent secrets with the CLI's secrets commands (see `lk agent --help`). Do not set the three `LIVEKIT_*`
variables there; LiveKit Cloud injects them.

## Self-host (k3s)

Build the image from this folder (`docker build -t moth-voice-agent agent/`) and run it with the three
`LIVEKIT_*` variables from a Secret. It needs outbound internet only. Note that self-hosted agents
count against WebRTC minutes, and some Inference features (turn detection, interruption) are free only
when hosted on LiveKit Cloud. This agent uses manual turns, so that does not apply.
