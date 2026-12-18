# MOTH voice scorekeeper agent

The push-to-talk voice agent for the live scorekeeper. Read this to run, test or deploy it. It is built with
[LiveKit Agents for Python](https://docs.livekit.io/agents/) (a uv project on Python 3.13), lives outside
the Next.js build, and runs on LiveKit Cloud or any container host.

## How it works

1. A scorekeeper or admin taps **Turn on voice** on the live scoring screen.
2. The app's `/api/voice/token` route dispatches this agent by name into a new room,
   `moth-game-<gameId>-<session>`.
3. The agent waits for the scorekeeper (identity `scorekeeper-<userId>`) and ignores anyone else. It reads
   the rosters over RPC and keeps its audio input off.
4. The scorekeeper holds the mic button (or Space) to talk. The tab calls `start_turn` on press and
   `end_turn` on release ([manual turn control](https://docs.livekit.io/agents/logic/turns/#manual)), so
   audio is processed only while the button is held.
5. Each tool (`src/moth_agent/tools.py`) is an RPC back to the tab. The tab runs the app's normal server
   actions (`lib/voice/commands.ts`).
6. The agent sends each finished line of the conversation to the tab on `moth.log`. The tab saves it, with
   every tool call, to the game's admin-only voice log.

The agent has no database access. Its only app secret is the optional cost-tracker token. At shutdown it
posts the session's usage to the app (`src/moth_agent/usage.py`, see [`docs/COSTS.md`](../../../docs/COSTS.md)).

The tab leaves the room after 3 minutes of quiet, or 2 minutes with the page hidden, because agent minutes
bill while the agent is in the room. The next press reconnects.

## What the scorekeeper can say

| Say | Tool |
| --- | --- |
| "Goal Blue twelve, assists seven and twenty-two" | `record_goal` |
| "Penalty Yellow nine, tripping" | `record_penalty` |
| "Start the period" | `start_period` |
| "End of period" | `advance_period` |
| "Stop the clock" / "Start the clock" | `pause_clock` / `resume_clock` |
| "Set the clock to ten oh two" | `set_clock` |
| "Undo that" | `undo_last_event` |
| "What's the score?" | `get_game_state` |
| "Pull up the lineup" | `show_lineup` |
| "Blue twelve is out" | `mark_out` |
| "Garvin's back in" | `mark_in` |
| "Add sub Jordan Lee for Yellow on defense" | `add_sub` |

- `show_lineup` opens the lineup sheet on the scorekeeper's screen. Any other lineup request ("edit the
  lineup") uses it too.
- `mark_out`, `mark_in` and `add_sub` open the lineup sheet first, so the scorekeeper sees the change land.
- `mark_out` is refused for a player who already has a goal, assist or penalty.
- `mark_in` is for a rostered player. Use `add_sub` for anyone not on the team's roster.

The in-app "What can I say?" list is `lib/voice/help.ts`. A test checks that every tool has an example.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | | LiveKit Cloud injects these. Set them yourself for local dev or self-hosting. |
| `LIVEKIT_AGENT_NAME` | `moth-scorekeeper` | Must match the app's `LIVEKIT_AGENT_NAME`. To test a local copy without taking sessions from the deployed agent, use another name in both (for example `moth-scorekeeper-dev`). |
| `VOICE_STT_MODEL` | `deepgram/nova-3` | LiveKit Inference model. Player names are sent as keyterms. |
| `VOICE_STT_LANGUAGE` | `en` | |
| `VOICE_LLM_MODEL` | `google/gemma-4-31b-it` | A small model with reliable tool calls. |
| `VOICE_TTS_MODEL` | `cartesia/sonic-3` | Expressive mode is on, and Cartesia and Fish Audio voices speak at 1.15× (`TTS_SPEED` in `config.py`). |
| `VOICE_TTS_VOICE` | `9626c31c-bec5-4cca-baa8-f8ba9e84c8bc` | Voice id for the TTS model. |
| `VOICE_NOISE_CANCELLATION` | `1` | ai-coustics noise cancellation on the scorekeeper's audio. `0` turns it off. |
| `USAGE_INGEST_URL` | | Cost tracker endpoint, for example `https://<site>/api/admin/usage/ingest`. |
| `USAGE_INGEST_TOKEN` | | Same value as the app's `USAGE_INGEST_TOKEN`. Usage is reported only when both are set. |

The defaults use [LiveKit Inference](https://docs.livekit.io/agents/models/), so you need no provider keys.
The free Build plan includes $2.50 of Inference credit. Heavy use needs more credit or your own keys.

To use your own provider keys:

1. Add the provider plugin, for example `uv add livekit-plugins-deepgram`.
2. In `src/moth_agent/main.py`, pass its STT, LLM or TTS object instead of `inference.*`.
3. Add the key as an agent secret.

## Run the agent locally

Requires [uv](https://docs.astral.sh/uv/). It installs Python 3.13 for you.

1. Install dependencies:

   ```bash
   just install-scorekeeper
   ```

2. Create `apps/agents/scorekeeper/.env.local` and fill in `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`:

   ```bash
   cp apps/agents/scorekeeper/.env.example apps/agents/scorekeeper/.env.local
   ```

3. Start the agent. It connects to your LiveKit project and waits for dispatches:

   ```bash
   just dev-scorekeeper
   ```

4. In another terminal, run the app with `NEXT_PUBLIC_VOICE_SCOREKEEPER=1` and the same `LIVEKIT_*` values in
   the root `.env.local`:

   ```bash
   just dev
   ```

5. Open a game's live scoring screen and tap **Turn on voice**.

## Test

```bash
just test-scorekeeper
```

This runs `ruff check`, `ruff format --check` and the unit tests. They need no network.

The turn tests call LiveKit Inference and need `apps/agents/scorekeeper/.env.local`. They are skipped by default. Run them with:

```bash
cd apps/agents/scorekeeper && uv run pytest -m llm
```

## Deploy

Deploys use the [LiveKit CLI](https://docs.livekit.io/intro/basics/cli/) and the
[Dockerfile](https://docs.livekit.io/deploy/agents/builds/) in this folder.

First time only:

```bash
cd apps/agents/scorekeeper
lk cloud auth      # link the CLI to your LiveKit Cloud project
lk agent create    # register the agent, write livekit.toml, build and deploy
```

Commit the `livekit.toml` that `lk agent create` writes.

After that, from the repo root:

```bash
just deploy-scorekeeper   # deploy to production (asks first; disconnects active sessions)
just status-scorekeeper   # show the agent's status
just logs-scorekeeper     # tail logs; e.g. `just logs-scorekeeper --log-type build`
```

The `just` recipes run `lk` as the LiveKit Cloud account that owns the MOTH projects (`lk_user` in the `justfile`), even when the CLI's default account is another one. To use a different account, set `MOTH_LK_USER` to its email or user id.

Set `USAGE_INGEST_URL`, `USAGE_INGEST_TOKEN` and any overrides (for example `VOICE_LLM_MODEL`) as agent
secrets with the CLI (see `lk agent --help`). Don't set the three `LIVEKIT_*` variables there. LiveKit Cloud
injects them.

## Self-host (k3s)

1. Build the image: `docker build -t moth-voice-agent apps/agents/scorekeeper/`.
2. Run it with the three `LIVEKIT_*` variables from a Secret. It needs outbound internet only.

Self-hosted agents count against WebRTC minutes. Some Inference features (turn detection, interruption) are
free only on LiveKit Cloud. This agent uses manual turns, so that doesn't apply here.
