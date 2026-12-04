# The Milkman (voice assistant)

A voice-only assistant for **signed-in** members. Tap **Milkman** (the solid ice carton pill, bottom right) or **More → Ask the Milkman** to open its panel,
then **Start a conversation**. Opening the panel costs nothing; only Start connects. Say
"when is my next game?" or "who's leading in goals?", and hear a one- or two-sentence answer. It can also
open pages in your tab, mark you in or out of a game, and post to the message board (see
[Voice actions](#voice-actions-rpc-into-your-tab)). There is no text chat. The agent itself never writes
data: writes run in your own browser tab, as you, after a spoken yes. It is off until `NEXT_PUBLIC_MILKMAN=1`
is set.

## How it works

```
signed-in browser ──POST /api/milkman/token──▶ Next.js (Supabase session required, else 401)
      │                                          └─ mints a 2-min LiveKit token for a random room
      │                                             `milkman-<uuid>`, dispatches agent `milkman`
      │                                             with metadata { userId, playerId, playerName,
      │                                             toolPass, toolsUrl }
      └──── LiveKit room (mic ⇄ agent audio) ────▶ agent-milkman/ (Python, LiveKit Agents)
                                                     STT → small LLM → TTS (LiveKit Inference)
                                                     tools ──POST /api/milkman/tools/<name>──▶ Next.js
                                                       Authorization: Bearer <toolPass>
```

- **Sign-in only.** The button renders only when `NEXT_PUBLIC_MILKMAN=1` *and* there is a session
  (`app/layout.tsx`). The token route calls `getAuthSession()` and returns **401** without a valid
  Supabase session. Anonymous use is not supported.
- **Who is asking.** The token route looks up the user's linked player (`players.user_id`) and always
  puts `userId` and `playerId` (null if unlinked) in the dispatch metadata. With a linked player, "my next game",
  "my stats" and "my team" just work. Without one, the agent asks which team or player.
- **No database key in the agent.** The agent calls read-only routes under `/api/milkman/tools/`.
  Each call carries a **tool pass**: an HMAC-signed token (`lib/milkman/toolauth.ts`) minted by the token
  route after the session check, valid 10 minutes, carrying the user id and linked player id. The routes
  verify it, then read through the same publishable (anon) Supabase client and RLS as the public pages.
  No service-role key is involved.
- **Time zone.** Every spoken time is formatted in `America/New_York` (`lib/milkman/speak.ts`, built on
  `lib/timezone.ts`), including "today / tomorrow" boundaries and ranges like "next week".
- **Names are resolved in code** (`lib/milkman/resolve.ts`): normalization, prefix/typo matching and a
  rough phonetic key, so "giant", "frozt giants", "Gonzales" work. Ambiguous names ("Morand",
  "blue") make the agent ask a clarifying question; unknown ones say so.

## Tools (read-only lookups)

| Tool | Arguments | Example |
| --- | --- | --- |
| `next_game` | team or player (default: you) | "When is my next game?" |
| `schedule` | team or player, range (today, tomorrow, this week, next week, this month, rest of season) | "What's the Giants' schedule next week?" |
| `standings` | season | "Who's in first?" |
| `stat_leaders` | stat (goals, assists, points, penalties), season, limit | "Who leads in goals?" |
| `player_stats` | player (default: you), season | "How many points do I have?" |
| `team_roster` | team, season | "Who's on Yellow?" |
| `last_result` | team or player | "Did we win last night?" |
| `current_season` | none | "What season is it?" |

Code: `lib/milkman/tools.ts` (logic, takes a `Repo`), `lib/milkman/repo.ts` (Supabase reads),
`lib/milkman/stats.ts` (aggregation: goals and assists count only for the player's own roster team, same
rule as the stats page; "PIM" is answered as the number of penalties, since only counts are recorded),
`app/api/milkman/tools/[tool]/route.ts`. Past seasons use `season_player_stats`; the current season is
computed from game events.

## Voice actions (RPC into your tab)

The agent can ask your open tab to do things over LiveKit RPC (`lib/milkman/rpc.ts` is the contract,
`lib/milkman/rpc-handlers.ts` the tab side, `components/MilkmanButton.tsx` registers the methods,
`agent-milkman/src/milkman/rpc.py` and `tools.py` call them). The tab only accepts calls from the agent
participant, and the room holds just you and the agent.

| You say | What exists in the app | What happens |
| --- | --- | --- |
| "Check the standings" | `/standings` page | Agent says the short answer (`standings` lookup) and opens the page via `show_page`. |
| "Check the schedule" | `/schedule` page | Agent answers (`schedule` / `next_game`) and opens the page. |
| "Show stats" | `/stats` page (and `/stats/all-time`) | Agent gives leaders (`stat_leaders` / `player_stats`) and opens `/stats`. |
| "Mark me in" / "Mark me out" | Player self check-in: `setAvailability` in `app/account/actions.ts`, the IN/OUT toggle on Account and game pages | Only your next game. Agent reads back in or out and which game, waits for yes, then the tab calls `setAvailability({ status })`. Later games are set on their game page in the app. |
| "Post to the message board" | Site board on the home page: `createPost` in `app/post-actions.ts` | Agent reads your words back verbatim, waits for yes, then the tab calls `createPost`. Then the tab opens the board. |

- **Navigation allowlist.** `show_page` takes a page key (`standings`, `schedule`, `stats`, `board`), never a
  path. The tab maps keys to paths and ignores anything else.
- **Next game only.** Availability has no "current game" concept in the data model; games are
  `scheduled`, `live` or `final`, and availability locks once a game starts. By voice you can change only
  **the game the Account page shows as "Your next game"** (the one the IN/OUT toggle acts on): your team's
  earliest still-scheduled game at or after now. Ask about a later game and the agent says to use that game's
  page in the app; the tab also refuses a later-game request. A live game is skipped; only if you have no
  upcoming scheduled game (for example the one on Account is already live) does the agent say availability
  is locked. The pick lives in `lib/milkman/availability.ts`.
- **The agent holds no write access.** Writes use the signed-in user's session through the existing server
  actions, so existing checks apply unchanged: you must be linked to a player, on a team in that game, and the
  game must still be scheduled; posts need a linked player, 1 to 2000 characters, and hit the database rate
  limits (5 a minute, 50 a day). Voice posts are additionally capped at 500 characters because they are read
  aloud. There is no profanity or moderation filter on the board today; admins can edit and delete posts.
- **Two steps, enforced in code.** `mark_availability` and `post_to_board` only *prepare*: the tab validates, stores
  one pending action (90 s, single use) and returns a read-back, and the tab shows "Waiting for your yes" in
  the panel, with **YES, DO IT** and **CANCEL** buttons for a loud rink. The buttons send "Yes." or "Cancel that."
  as typed chat on the `lk.chat` topic (the agent's default text input), so a tap goes through the same
  `confirm_action` path and code gate as a spoken yes. `confirm_action` sends only the pending id, so what runs is exactly what was read back.
  The agent also gates `confirm_action` in code: the next final thing you say after the read-back must be a
  short clear yes ("yes", "go ahead", "post it"). Anything else cancels it ("yes, but make it Thursday" is not
  a yes). The model cannot confirm in the same turn it prepared.
- **Session limits on writes.** At most 3 confirmed writes per Milkman session. Model-provided arguments are
  parsed and length-capped in the tab (`parseNavigate`, `parseMarkAvailability`, `parseBoardPost`), and the server
  actions validate again.
- **Data packets.** The token now grants `canPublishData` because RPC replies from the tab are data packets.
  The agent can still only call the fixed methods the tab registers.

Not built: editing or deleting posts, replying to threads, game-thread posts,
marking out other players outside check-in (captain/admin), or opening a specific player or team page.

## Pre-game check-in (scorekeepers and admins)

On a scheduled game's check-in screen (`/score/<gameId>`), a scorekeeper or admin can run check-in by voice.
The token route sets `canScore` in the dispatch metadata for the `admin` and `scorekeeper` roles; only then
does the agent get the check-in tools (`CheckInMilkmanAgent` in `tools.py`) and the check-in part of its prompt.

| You say | Tool | What happens |
| --- | --- | --- |
| "Blue twelve is out", "Garvin's in" | `checkin_set` | Ticks or unticks that player on the screen's list. |
| "Add sub Jordan Lee for Blue at forward" | `checkin_add_sub` | Adds someone already in the league as a ticked sub. New players are added on screen with **New sub**. |
| "Who's in?", "That's everyone" | `checkin_status` | Reads back each team's count and goalies, who on the roster isn't ticked, and "Tap Start game when you're ready." |
| "I'm out", "Mark me in" | `mark_availability` | On the check-in screen the tab changes the speaker's own row instead of saving their availability. |

- **Nothing is saved until START GAME.** While `RosterCheckIn` (start mode) is open it registers a bridge in
  `lib/milkman/checkin-registry.ts`. The `milkman.checkin.*` methods change the same unsaved state a tap does,
  through the pure functions in `lib/milkman/checkin.ts`. Names are matched with `lib/voice/resolve.ts`, and a
  name that fits more than one player is asked back. These changes need no spoken yes and don't count toward
  the 3-write limit.
- **The Milkman never starts the game.** The scorekeeper taps **Start game**.
- **Off the check-in screen** the check-in tools answer "Open the game's check-in screen on the Score page
  first."
- **It won't leave unsaved changes.** While the list differs from when the screen opened, `show_page` is
  refused: "Tap Start game first, or I'd lose your check-in changes."
- **You can see and undo each change.** The rows a voice command changed flash, and a strip at the top of the
  screen says what changed ("Garvin Smith → OUT") with **UNDO** for 8 seconds (`lib/milkman/checkin-change.ts`).
  During a call on this screen the panel shrinks to the last few lines of the conversation, so the roster stays
  in view (`milkman.css`).
- **Starting the game hangs up the Milkman.** The live screen (`HideChrome`) fires `moth:immersive`, and
  `MilkmanButton` leaves the room, so the Milkman's mic is never open next to the voice scorekeeper.
- The session limits are unchanged (30 s idle, 3 min cap, 5 sessions per 10 minutes). During a long check-in,
  tap the button again for each group of arrivals.

## Persona and greeting

The assistant's name is one value, `MILKMAN_PERSONA_NAME` on the agent (default `the Milkman`), used in the
prompt (`agent-milkman/src/milkman/config.py`, `instructions.py`). The greeting is one static line through TTS (no
LLM call): "Hey Doug, the Milkman here. What can I do for you?" (no name when your account is not linked to a
player). The panel in the tab lists what you can ask, with an example each (`lib/milkman/intro.ts`): marking in
or out and posting only for linked players, check-in only for scorekeepers and admins. The greeting is ordinary
agent speech, so it behaves like any other agent turn for the clocks: the idle timer is restarted when it plays,
so you still get the full 30 s to answer, and the 3 minute hard cap
runs from session start regardless.

## Cost controls

- Tap to start, no always-on listening. The agent greets with TTS only (no LLM call).
- Say "bye" (or "thanks, that's all") and the agent says a short goodbye and leaves (`end_session` tool).
- Agent leaves after **30 s** with nobody talking (`MILKMAN_IDLE_SECONDS`) and always after **3 min**
  (`MILKMAN_MAX_SECONDS`), with a short goodbye. The browser has backstop timers a few seconds longer
  (35 s and 3 min 10 s, `lib/milkman/config.ts`) in case the agent doesn't leave, and the room
  closes 20 s after it empties and holds at most 2 participants.
- Token route rate limit **per user id**: 5 sessions per 10 minutes and 20 per day
  (`lib/milkman/limit.ts`). It is in memory, so on Vercel each warm instance counts separately. Treat it as
  a soft guard and also set a spend limit in LiveKit Cloud.
- Small defaults: `deepgram/nova-3` STT, `openai/gpt-4.1-mini`, and Fish Audio `fishaudio/s2.1-pro` TTS
  ($15 per 1M characters) with [expressive mode](https://docs.livekit.io/agents/models/tts/expressive/)
  on, all on LiveKit Inference.
  Answers are 1 to 2 sentences, so TTS usage stays small. Typical session: well under 2 minutes of agent time.


## The live panel

Before a call, the panel lists what you can ask and offers a few examples as buttons ("Who leads in goals?",
"Open the standings", "Mark me out"): tapping one starts the call and asks it for you once the Milkman has
greeted (sent as typed chat, like the Yes and Cancel buttons). Only reads, page opens and writes the Milkman
confirms are tappable (`tap` in `lib/milkman/intro.ts`). While it connects, **Cancel** stops it. A blocked or
missing microphone says how to fix it (`lib/milkman/mic-error.ts`).

During a call the panel reads like a chat. The Agents UI bar visualizer sits small in the header's avatar circle
(`components/agents-ui/agent-audio-visualizer-bar.tsx`, added with
`bunx shadcn add @agents-ui/agent-audio-visualizer-bar`, kept as shipped and skipped by lint), next to whether the
Milkman is listening, thinking or speaking. Below it is the conversation (your words, as speech-to-text heard them,
in bubbles on the right, the latest marked "What the Milkman heard. Wrong? Just say it again."; the Milkman's as
plain text), then a reminder of what to say, any pending yes, and a **mute** button beside **END CALL**.

- **Before it ends on its own** the panel counts down: the last 8 seconds of the agent's 30 seconds of quiet
  ("Still there? Say something…") and the last 30 seconds of its 3 minutes (`lib/milkman/countdown.ts`).
- **After the Milkman opens a page** the call shrinks to its last few lines so the page shows; a header button
  switches between that and the whole conversation (`data-compact` in `milkman.css`).
- **Collapsed**, the pill says ON THE LINE, or CONFIRM? in gold while a yes is waiting. The closed pill
  slides away while you scroll down and comes back when you scroll up or reach the top or bottom of the page, so it doesn't sit on the page; the page
  bottom also has room for it so it never covers the last row.
- **Closing:** out of a call, tapping anywhere outside the panel closes it. During a call it stays open so you
  can use the pages behind it. Opening the phone More sheet collapses it to the pill.
- **On a phone** the panel is a bottom sheet you can swipe down from its header. A phone on its side gets the
  sheet too (the card needs at least 600px of height).

Admins (and everyone in local dev) also see every tool the agent ran and every request it made to the tab. Each
run of them between two messages folds to one line ("4 steps · 1 failed") with a dot per step (gold for an agent
tool, blue for a tab request, red when it failed); tap it to see each step with its arguments and what it returned,
and tap a step for its whole result (`chatItems` and `stepResult` in `lib/milkman/log.ts`).

**When a call ends** the panel says why ("Ended after 30 seconds of quiet", "Ended at the 3-minute limit",
"You said bye", "You ended the call", "Lost the connection") and lists what it changed ("Opened stats.",
"12 Morand out for Blue."), or "Nothing was changed." The agent sets its reason on its participant attribute
`milkman.end` just before it leaves (`END_ATTRIBUTE` in `main.py` and `lib/milkman/ended.ts`; a test keeps them
in step). The note clears once you close the panel after seeing it.

### How the admin log is built

The tab sees transcripts and its own requests directly. Lookups run in the agent, so after each batch of
tool calls the agent sends a summary to the person's tab on the `milkman.log` text stream topic
(`agent-milkman/src/milkman/debuglog.py`, outputs cut to 400 characters). The tab builds the log in
`lib/milkman/log.ts`. Nothing is stored: closing the tab loses it. Voices to try are in
[MILKMAN-VOICES.md](./MILKMAN-VOICES.md).

## Model settings

Admins type the Milkman's STT, STT language, LLM, TTS and TTS voice on **`/admin/settings`** (also in the
admin nav as **Settings**). Any LiveKit Inference id works; the fields suggest the ones checked against the
[LiveKit Inference model list](https://docs.livekit.io/agents/models/inference/) on 2026-12-04 (`lib/milkman/models.ts`),
and include the sports-page voices from [MILKMAN-VOICES.md](./MILKMAN-VOICES.md) with the TTS model each needs. Choices are stored in the one-row
`milkman_settings` table (`supabase/migrations/0036_milkman_settings.sql`; null means "use the env default").
The token route reads the row when it mints a session and puts the effective models in the agent dispatch
metadata, so a change takes effect on the **next session** with no agent redeploy.

- **Shape check.** Saving, the token route and the agent (`agent-milkman/src/milkman/models.py`) all accept only
  well-formed ids: `provider/model` for the models, a language code such as `en` or `en-US`, and a voice id or
  name on its own (no `model:` prefix). Anything else falls back to the env default. The two pattern sets are
  kept in step by a test.
- **Test buttons.** **Test language model** sends one tiny chat request to LiveKit Inference. **Test voice**
  speaks "Hey, the Milkman here…" with the typed TTS model and voice and plays it back, with LiveKit's
  silent fallback turned off so a wrong voice fails instead of quietly using another
  (`lib/milkman/inference-check.ts`). Each is a real request billed to the Milkman's LiveKit project, a few
  seconds of audio at most. Speech to text isn't tested here because it needs audio in.
- **Fallback in a session.** If a chosen model or voice differs from the env default, the agent passes the
  default as a backup: LiveKit Inference switches STT and TTS server-side, and the LLM goes through
  `llm.FallbackAdapter`. A model that breaks mid-session falls back instead of ending it.

Language is a separate slot (default `en`); use that rather than a `:en` suffix on the model id. GPT-4.1 mini
stays the LLM default even though LiveKit currently marks it deprecated.

The cost tracker (`/admin/costs`) needs a price row for any model you switch to that isn't already
priced; unpriced usage shows as unpriced. This page is a sibling of the costs page, built to be easy
to link from there (there is already a link the other way).

## Environment variables

App (Vercel):

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_MILKMAN` | `1` turns the button and token route on. Unset in prod until you're ready. |
| `MILKMAN_LIVEKIT_URL`, `MILKMAN_LIVEKIT_API_KEY`, `MILKMAN_LIVEKIT_API_SECRET` | The Milkman's own LiveKit Cloud project, the one its agent is deployed to. Set all three or none: with only some set, the Milkman stays off rather than mix two projects. Unset, it uses `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`, the voice scorekeeper's project. |
| `MILKMAN_AGENT_NAME` | Optional, default `milkman`. Must match the agent's `MILKMAN_AGENT_NAME`. |
| `MILKMAN_TOOLS_SECRET` | Optional. Signs tool passes. Defaults to the Milkman's LiveKit API secret. |
| `MILKMAN_TOOLS_URL` | Optional origin for the agent's tool calls. Defaults to the request origin. Set it to the production URL if sessions start from a domain the agent can't reach. |
| `LIVEKIT_AGENT_DEPLOYMENT_TARGET` | Optional. App-side only. Set to `staging` on the Vercel staging / Preview environment so the token route dispatches the staging agent. Leave unset on production. Distinct from the container-side `LIVEKIT_AGENT_DEPLOYMENT` that LiveKit Cloud injects into the agent worker. |

Agent (`agent-milkman/`, LiveKit Cloud injects the `LIVEKIT_*` ones):
`MILKMAN_AGENT_NAME`, `MILKMAN_STT_MODEL`, `MILKMAN_STT_LANGUAGE`, `MILKMAN_LLM_MODEL`,
`MILKMAN_TTS_MODEL`, `MILKMAN_TTS_VOICE`, `MILKMAN_IDLE_SECONDS`, `MILKMAN_MAX_SECONDS`,
`MILKMAN_TOOL_TIMEOUT_MS`, `MILKMAN_PERSONA_NAME`, and `USAGE_INGEST_URL` / `USAGE_INGEST_TOKEN` for the cost tracker
([`COSTS.md`](./COSTS.md)). See `agent-milkman/README.md`.

## Deploy

1. Create a LiveKit Cloud project for the Milkman (or reuse the scorekeeper's). Add
   `NEXT_PUBLIC_MILKMAN=1` in Vercel (Preview first), plus the three `MILKMAN_LIVEKIT_*` vars for a
   separate project (a shared project uses the `LIVEKIT_*` ones), and redeploy.
2. Deploy the agent (first time, from your machine):
   ```bash
   cd agent-milkman
   lk cloud auth
   lk agent create      # registers the agent, writes livekit.toml, builds, deploys production
   lk agent logs
   ```
   Use the agent name `milkman` (or set `MILKMAN_AGENT_NAME` on both sides). Commit `livekit.toml`.
3. Sign in, tap **Milkman**, then **Start a conversation**, and ask something.

Preview deployments behind Vercel Deployment Protection can't be reached by the agent's tool calls.
Point `MILKMAN_TOOLS_URL` at an unprotected deployment, or test on staging/prod.

### Staging deploys (GitHub Action)

Non-production deployments need the [Ship plan or higher](https://livekit.com/pricing). The workflow at
`.github/workflows/deploy-milkman-agent-staging.yml` runs `lk agent deploy --deployment staging` when
`agent-milkman/` changes are pushed to the `staging` branch (or on `workflow_dispatch`). Production
deploys stay manual (`lk agent deploy` or `lk agent promote --deployment staging`).

One-time setup:

1. Run `lk agent create` in `agent-milkman/` and commit `livekit.toml`. If you would rather not commit it, set the optional `LIVEKIT_MILKMAN_AGENT_ID` repo secret to the agent id instead.
2. Add GitHub repo secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` (Settings → Secrets and variables → Actions).
3. Set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel environment that serves staging / Preview, and leave it unset on Production. This is an app-side variable. Do not confuse it with `LIVEKIT_AGENT_DEPLOYMENT`, which LiveKit Cloud injects into the agent container (`staging` here, empty string in production).

Staging redeploys have no drain period: they immediately disconnect any active sessions. Only use the staging deployment for traffic that can tolerate that.

## Working on it

```bash
bun run test                                  # includes lib/milkman/*
cd agent-milkman && uv sync && uv run ruff check && uv run pytest
uv run pytest -m llm                          # turn tests against LiveKit Inference (needs .env.local)
```

Or from the repo root: `just dev` (the app; `NEXT_PUBLIC_MILKMAN=1` in `.env.local` shows the button), `just dev-milkman`, `just test-milkman`.

The agent is a separate Python project (excluded from the root `tsconfig.json` and ESLint).
