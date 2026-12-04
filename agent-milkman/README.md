# The Milkman agent

Voice agent for the MOTH site (league Q&A, plus mark-out and board posts via the open tab), built with
[LiveKit Agents for Python](https://docs.livekit.io/agents/) (uv project, Python 3.13). Separate project, outside the
Next.js build. Full design, cost controls and deploy steps: [`docs/MILKMAN.md`](../docs/MILKMAN.md).

The app's `/api/milkman/token` route (signed-in users only) dispatches this agent by name (`milkman`)
into a fresh room. The agent greets, listens with speech-to-text turn detection, and answers with tools
(`src/milkman/tools.py`) that call the app's read-only `/api/milkman/tools/<name>` routes with a signed pass from
the dispatch metadata. It has no database key and no app secrets. It leaves when you say bye (`end_session`), after 30 s idle, or after 3 min total. It can also ask the person's open tab, over LiveKit RPC (`src/milkman/rpc.py`), to open a page or to prepare a write (mark out, post to the board) that the tab runs as the signed-in user after a spoken yes heard by speech-to-text (`ConfirmGate`). It never writes itself. For admins and scorekeepers (`canScore` in the metadata) it also runs pre-game check-in on the open check-in screen (`checkin_status`, `checkin_set`, `checkin_add_sub`); those only change the screen's unsaved list until the scorekeeper taps Start game.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | | Injected by LiveKit Cloud. Set them yourself for local dev. |
| `MILKMAN_AGENT_NAME` | `milkman` | Must match the app. |
| `MILKMAN_STT_MODEL` / `MILKMAN_STT_LANGUAGE` | `deepgram/nova-3` / `en` | LiveKit Inference model string. |
| `MILKMAN_LLM_MODEL` | `openai/gpt-4.1-mini` | |
| `MILKMAN_TTS_MODEL` / `MILKMAN_TTS_VOICE` | `fishaudio/s2.1-pro` / `536d3a5e000945adb7038665781a4aca` | Fish Audio on LiveKit Inference, with expressive mode on. |
| `MILKMAN_IDLE_SECONDS` | `30` | Leave after this long with nobody talking. |
| `MILKMAN_MAX_SECONDS` | `180` | Hard cap per session. |
| `MILKMAN_TOOL_TIMEOUT_MS` | `8000` | Timeout for each data-route call. |
| `USAGE_INGEST_URL` / `USAGE_INGEST_TOKEN` | | Cost tracker ([`docs/COSTS.md`](../docs/COSTS.md)). Usage is reported only when both are set. |
| `MILKMAN_PERSONA_NAME` | `Junior Milkman` | What the assistant calls itself in the greeting and prompt. Ideas: Half & Half, Milk Duds, Skim, Cream of the Crop. |

## Local development

Requires [uv](https://docs.astral.sh/uv/) (it installs Python 3.13 for you).

```bash
cd agent-milkman
uv sync
cp .env.example .env.local                 # LIVEKIT_URL / key / secret
uv run python -m milkman.main dev
uv run ruff check && uv run pytest         # unit tests (no network)
uv run pytest -m llm                       # turn tests against LiveKit Inference
```

The same commands are `just install-milkman`, `just dev-milkman` and `just test-milkman` from the repo root, and
`just dev` runs the app; set `NEXT_PUBLIC_MILKMAN=1` in its `.env.local` to show the button.

## Deploy to LiveKit Cloud

```bash
lk cloud auth
lk agent create                      # first time (agent name: milkman); writes livekit.toml
lk agent deploy                      # later production changes (manual)
lk agent deploy --deployment staging # staging copy (also run by CI)
lk agent logs
```

`just deploy-milkman` (production, asks first), `just status-milkman` and `just logs-milkman` wrap these.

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
