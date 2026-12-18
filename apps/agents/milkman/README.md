# The Milkman agent

The voice agent behind the Milkman, the app's voice assistant for signed-in members. Read this to run, test or
deploy it. What the Milkman does, how the app side works, and the app's env vars are in
[`docs/MILKMAN.md`](../../../docs/MILKMAN.md).

It is built with [LiveKit Agents for Python](https://docs.livekit.io/agents/) (a uv project on Python 3.13)
and lives outside the Next.js build.

## How it works

1. The app's `/api/milkman/token` route (signed-in users only) dispatches this agent by name (`milkman`) into
   a new room.
2. The agent greets the person with one fixed line through TTS (no LLM call), then listens. Turns end by
   speech-to-text turn detection.
3. Lookup tools (`src/milkman/tools.py`) call the app's read-only `/api/milkman/tools/<name>` routes with a
   signed tool pass from the dispatch metadata. The agent has no database key and no app secrets.
4. To open a page or make a change (mark in or out, post to the board), the agent asks the person's open
   tab over LiveKit RPC (`src/milkman/rpc.py`). The tab runs changes as the signed-in user, and only after a
   clear spoken or tapped yes. A gate in code (`ConfirmGate`) blocks `confirm_action` otherwise. The agent
   never writes itself.
5. For admins and scorekeepers (`canScore` in the metadata) it also runs pre-game check-in on the open
   check-in screen (`checkin_status`, `checkin_set`, `checkin_add_sub`). Those change only the screen's
   unsaved list until the scorekeeper taps **Start game**.
6. It leaves when the person says bye (`end_session`), after 30 seconds of quiet, or after 3 minutes. Just
   before it leaves it sets the `milkman.end` attribute to the reason.

The models and voice come from `/admin/settings`, passed in the dispatch metadata. Where an admin hasn't set
one, the env defaults below apply.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | | LiveKit Cloud injects these. For local dev, use the Milkman's project: the app's `MILKMAN_LIVEKIT_*` values, or its `LIVEKIT_*` values if the Milkman shares the scorekeeper's project. With the wrong project the agent never joins. |
| `MILKMAN_AGENT_NAME` | `milkman` | Must match the app's `MILKMAN_AGENT_NAME`. |
| `MILKMAN_STT_MODEL` | `deepgram/nova-3` | LiveKit Inference model. |
| `MILKMAN_STT_LANGUAGE` | `en` | |
| `MILKMAN_LLM_MODEL` | `google/gemma-4-31b-it` | |
| `MILKMAN_TTS_MODEL` | `fishaudio/s2.1-pro` | Fish Audio on LiveKit Inference, with expressive mode on. Fish Audio and Cartesia voices speak at 1.15× (`TTS_SPEED` in `models.py`). |
| `MILKMAN_TTS_VOICE` | `536d3a5e000945adb7038665781a4aca` | Ethan. Other voices: [`docs/MILKMAN-VOICES.md`](../../../docs/MILKMAN-VOICES.md). |
| `MILKMAN_IDLE_SECONDS` | `30` | Leave after this long with nobody talking. |
| `MILKMAN_MAX_SECONDS` | `180` | Hard cap per session. |
| `MILKMAN_TOOL_TIMEOUT_MS` | `8000` | Timeout for each data-route call. |
| `MILKMAN_PERSONA_NAME` | `the Milkman` | What the assistant calls itself in the prompt. Up to 40 characters. The spoken greeting always says "the Milkman". |
| `USAGE_INGEST_URL`, `USAGE_INGEST_TOKEN` | | Cost tracker ([`docs/COSTS.md`](../../../docs/COSTS.md)). Usage is reported at session end only when both are set. Locally: `http://127.0.0.1:3001/api/admin/usage/ingest` with the app's `USAGE_INGEST_TOKEN`. |

## Run the agent locally

Requires [uv](https://docs.astral.sh/uv/). It installs Python 3.13 for you.

1. Install dependencies:

   ```bash
   just install-milkman
   ```

2. Create `apps/agents/milkman/.env.local` and fill in the three `LIVEKIT_*` values (see the table above):

   ```bash
   cp apps/agents/milkman/.env.example apps/agents/milkman/.env.local
   ```

3. Start the agent. It connects to the Milkman's LiveKit project and waits for dispatches:

   ```bash
   just dev-milkman
   ```

4. In another terminal, run the app with `NEXT_PUBLIC_MILKMAN=1` in the root `.env.local`:

   ```bash
   just dev
   ```

5. Sign in, tap **Milkman**, then **Start a conversation**.

## Test

```bash
just test-milkman
```

This runs `ruff check`, `ruff format --check` and the unit tests. They need no network.

The turn tests call LiveKit Inference and need `apps/agents/milkman/.env.local`. They are skipped by default. Run
them with:

```bash
cd apps/agents/milkman && uv run pytest -m llm
```

## Deploy

First time only, create the agent and commit the `livekit.toml` it writes:

```bash
cd apps/agents/milkman
lk cloud auth
lk agent create    # agent name: milkman; writes livekit.toml, builds and deploys production
```

After that, from the repo root:

```bash
just deploy-milkman   # deploy to production (asks first; disconnects active sessions)
just status-milkman   # show the agent's status
just logs-milkman     # tail logs; e.g. `just logs-milkman --log-type build`
```

These recipes pass `--project moth-milkman`, so the LiveKit CLI must know the Milkman's project by that name.
Check with `lk project list`. The `just` recipes run `lk` as the LiveKit Cloud account that owns the MOTH projects (`lk_user` in the `justfile`), even when the CLI's default account is another one. To use a different account, set `MOTH_LK_USER` to its email or user id.

Set `USAGE_INGEST_URL`, `USAGE_INGEST_TOKEN` and any overrides as agent secrets with the CLI (see
`lk agent --help`). Don't set the three `LIVEKIT_*` variables there. LiveKit Cloud injects them.

### Staging

A `staging` deployment needs the LiveKit [Ship plan or higher](https://livekit.com/pricing).

1. Deploy it:

   ```bash
   cd apps/agents/milkman
   lk agent deploy --project moth-milkman --deployment staging
   ```

2. Set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel staging / Preview environment, so the app's
   token route dispatches this deployment. Leave it unset on Production. This is an app-side variable. It is
   not `LIVEKIT_AGENT_DEPLOYMENT`, which LiveKit Cloud sets inside the agent container (`staging` here, empty
   in production).

Staging deploys have no drain period. They disconnect active sessions at once. To move staging to production,
run `lk agent promote --project moth-milkman --deployment staging`.
