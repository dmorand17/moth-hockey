# The Milkman (voice assistant)

The Milkman is a voice assistant for signed-in league members. This doc covers what it does for you, how it
works, and how to set it up and deploy it. Members only need the first section.

## What it does for you

Ask a question out loud and the Milkman answers in a sentence or two. It can also open pages, mark you in or
out of your next game, and post to the message board. There is no text chat.

### Start a call

1. Tap the **Milkman** pill at the bottom right. On a phone you can also use **More → Ask the Milkman**.
2. Tap **Start a conversation**, or tap one of the example questions.
3. Allow the microphone if the browser asks.

Opening the panel is free. Only **Start a conversation** connects a call.

### Things you can say

| You say | What happens |
| --- | --- |
| "When is my next game?" | Tells you the date, time and opponent. |
| "What's the Giants' schedule next week?" | Reads the schedule for that team and range. |
| "Who's in first?" | Reads the top of the standings. |
| "Who leads in goals?" | Reads the stat leaders (goals, assists, points or penalties). |
| "How many points do I have?" | Reads your stats, or another player's. |
| "Who's on Yellow?" | Reads a team's roster. |
| "Did we win last night?" | Reads the last result for a team or player. |
| "What season is it?" | Names the current season. |
| "Open the standings" | Opens Standings, Schedule, Stats or the message board in your tab. |
| "Mark me out" / "Mark me in" | Changes your availability for your next game, after you say yes. |
| "Post to the message board" | Posts your words to the board, after you say yes. |
| "Bye" / "Thanks, that's all" | Says goodbye and hangs up. |

"My" questions work when your account is linked to a player. If it isn't, the Milkman asks which team or
player you mean. Marking in or out and posting also need a linked player. If a name matches more than one
player or team, the Milkman asks which one you mean.

### Changes always need a yes

Before it changes anything, the Milkman reads the change back and waits. Say "yes", "go ahead" or "post it",
or tap **YES, DO IT**. Anything else cancels it. "Yes, but make it Thursday" is not a yes. Tap **CANCEL** to
drop it.

- You can make at most 3 changes per call.
- Mark in or out works only for your next game (the one shown as "Your next game" on your Account page).
  Change later games on their game page.
- Voice posts are capped at 500 characters because they are read back to you.

### When a call ends

A call ends when you say bye, tap **END CALL**, stay quiet for 30 seconds, or reach 3 minutes. The panel
counts down the last 8 seconds of quiet ("Still there? Say something…") and the last 30 seconds of the
3 minutes. Afterwards it says why the call ended and lists what changed, or "Nothing was changed."

You can start up to 5 calls in 10 minutes and 20 a day.

### The pill and the panel

- **The pill** says **Milkman**. During a call it says **On the line**, and turns gold with **Confirm?**
  while a yes is waiting.
- **Scrolling** down hides the pill. Scrolling up, or reaching the top or bottom of the page, brings it
  back. It never hides during a call.
- **Closing.** Out of a call, tap anywhere outside the panel to close it. During a call the panel stays open
  so you can use the page behind it. Opening the phone **More** sheet collapses the panel to the pill.
- **On a phone** the panel is a bottom sheet. Swipe down on its header to collapse it.
- **During a call** the panel shows the conversation. Your words appear as the Milkman heard them; if they're
  wrong, just say it again. Use **mute** to turn off your microphone without hanging up.
- **After it opens a page**, the panel shrinks to the last few lines so you can see the page. A button in the
  header switches back to the whole conversation.

## Pre-game check-in (scorekeepers and admins)

Scorekeepers and admins can run pre-game check-in by voice. Open the game's check-in screen
(`/score/<gameId>`) first, then start a call.

| You say | Tool | What happens |
| --- | --- | --- |
| "Blue twelve is out", "Garvin's in" | `checkin_set` | Ticks or unticks that player on the list. |
| "Add sub Jordan Lee for Blue at forward" | `checkin_add_sub` | Adds an existing league player as a ticked sub. Add brand-new players on screen with **New sub**. |
| "Who's in?", "That's everyone" | `checkin_status` | Reads each team's count and goalies, who on the roster isn't ticked, then "Tap Start game when you're ready." |
| "I'm out", "Mark me in" | `mark_availability` | Changes your own row on the list instead of saving your availability. |

- **Nothing is saved until you tap Start game.** Voice changes edit the same unsaved list your taps do. They
  need no yes and don't count toward the 3-change limit.
- **The Milkman never starts the game.** You tap **Start game**.
- **You can see and undo each change.** Changed rows flash, and a strip at the top says what changed
  ("Garvin Smith → OUT") with **UNDO** for 8 seconds.
- **It won't lose your changes.** While the list has unsaved changes, it refuses to open another page: "Tap
  Start game first, or I'd lose your check-in changes."
- **The roster stays visible.** On this screen the panel shrinks to the last few lines of the call.
- **Starting the game hangs up the Milkman**, so its mic is never open next to the voice scorekeeper.
- The normal limits apply (30 seconds quiet, 3 minutes per call). For a long check-in, start a new call for
  each group of arrivals.
- Off the check-in screen, these tools answer "Open the game's check-in screen on the Score page first."

## How it works

```
signed-in browser ──POST /api/milkman/token──▶ Next.js (Supabase session required, else 401)
      │                                          └─ mints a 2-min LiveKit token for a new room
      │                                             `milkman-<uuid>`, dispatches agent `milkman`
      │                                             with metadata { userId, playerId, playerName,
      │                                             canScore, toolPass, toolsUrl, models }
      └──── LiveKit room (mic ⇄ agent audio) ────▶ apps/agents/milkman/ (Python, LiveKit Agents)
                                                     STT → LLM → TTS (LiveKit Inference)
                                                     tools ──POST /api/milkman/tools/<name>──▶ Next.js
                                                       Authorization: Bearer <toolPass>
```

- **Sign-in only.** The pill shows only when `NEXT_PUBLIC_MILKMAN=1` and someone is signed in
  (`app/layout.tsx`). The token route returns 401 without a Supabase session and 429 past the rate limit.
- **Who is asking.** The token route looks up the user's linked player (`players.user_id`). It puts
  `userId`, `playerId` (null if unlinked) and `playerName` in the dispatch metadata. `canScore` is true for
  the `admin` and `scorekeeper` roles and turns on the check-in tools.
- **No database key in the agent.** The agent reads data through `/api/milkman/tools/<name>`. Each call
  carries a tool pass: an HMAC-signed token (`lib/milkman/toolauth.ts`) holding the user and player ids,
  valid 10 minutes. The routes check it, then read with the publishable (anon) Supabase client under the same
  RLS (row-level security) as the public pages. No service-role key is used.
- **The agent never writes.** Writes run in your browser tab, as you, through the app's normal server actions.
- **Time zone.** Every spoken time uses `America/New_York` (`lib/milkman/speak.ts`), including "today",
  "tomorrow" and "next week".
- **Names are matched in code** (`lib/milkman/resolve.ts`). It handles case, prefixes, typos and similar
  sounds, so "giant", "frozt giants" and "Gonzales" all work.

### Lookup tools (read-only)

| Tool | Arguments | Example |
| --- | --- | --- |
| `next_game` | team or player (default: you) | "When is my next game?" |
| `schedule` | team or player, range (today, tomorrow, this week, next week, this month, rest of season) | "What's the Giants' schedule next week?" |
| `standings` | season | "Who's in first?" |
| `stat_leaders` | stat (goals, assists, points, penalties), season, limit (default 3, max 10) | "Who leads in goals?" |
| `player_stats` | player (default: you), season | "How many points do I have?" |
| `team_roster` | team, season | "Who's on Yellow?" |
| `last_result` | team or player | "Did we win last night?" |
| `current_season` | none | "What season is it?" |

Code: `lib/milkman/tools.ts` (logic), `lib/milkman/repo.ts` (Supabase reads), `lib/milkman/stats.ts`
(totals) and `app/api/milkman/tools/[tool]/route.ts`. Goals and assists count only for the player's own
roster team, the same rule as the Stats page. "PIM" is answered as a count of penalties, because only counts
are recorded. Past seasons read `season_player_stats`. The current season is computed from game events.

### Tab actions (RPC into your tab)

The agent asks your open tab to act over LiveKit RPC (remote procedure calls).

- `lib/milkman/rpc.ts`: the contract.
- `lib/milkman/rpc-handlers.ts`: the tab side.
- `components/MilkmanButton.tsx`: registers the methods.
- `apps/agents/milkman/src/milkman/rpc.py` and `tools.py`: the agent side.

The tab accepts calls only from the agent, and the room holds at most two people: you and the agent.

| Agent tool | What the tab does |
| --- | --- |
| `show_page` | Opens a page by key: `standings`, `schedule`, `stats` or `board`. The tab maps keys to paths and ignores anything else. |
| `mark_availability` | Prepares an in/out change for your next game (`setAvailability` in `app/account/actions.ts`). |
| `post_to_board` | Prepares a board post (`createPost` in `app/post-actions.ts`), then opens the board after it posts. |
| `confirm_action` / `cancel_action` | Runs or drops the prepared change. |
| `end_session` | Says goodbye and leaves. |

**Confirmation rules, enforced in code:**

1. `mark_availability` and `post_to_board` only prepare. The tab checks the request, stores one pending
   action (single use, expires after 90 seconds) and returns a read-back.
2. The panel shows "Waiting for your yes" with **YES, DO IT** and **CANCEL**. The buttons send "Yes." or
   "Cancel that." as typed chat on the `lk.chat` topic, so a tap goes through the same check as a spoken yes.
3. The agent allows `confirm_action` only if your next finished sentence after the read-back is a short,
   clear yes. Anything else cancels. The model can't confirm in the same turn it prepared.
4. `confirm_action` sends only the pending id, so what runs is exactly what was read back.

**Limits on writes:**

- At most 3 confirmed writes per call.
- The tab parses and length-caps every argument (`parseNavigate`, `parseMarkAvailability`,
  `parseBoardPost`). The server actions check again.
- Availability: you must be linked to a player on a team in the game, and the game must still be scheduled.
  The "next game" is your team's earliest scheduled game at or after now (`lib/milkman/availability.ts`).
  A live game is skipped. If you have no upcoming scheduled game, the agent says availability is locked.
- Posts: a linked player, 1 to 500 characters by voice (2000 in the app), and the database rate limits
  (5 a minute, 50 a day). There is no profanity filter. Admins can edit and delete posts.
- The token grants `canPublishData` because RPC replies are data packets. The agent can still call only the
  fixed methods the tab registers.

Not built: editing or deleting posts, replying to threads, game-thread posts, marking other players out
outside check-in, and opening a specific player or team page.

### Check-in wiring

While the check-in screen (`RosterCheckIn` in start mode) is open, it registers a bridge in
`lib/milkman/checkin-registry.ts`. The `milkman.checkin.*` methods change its unsaved state through the pure
functions in `lib/milkman/checkin.ts`. Names are matched with `lib/voice/resolve.ts`. The change strip and
UNDO live in `lib/milkman/checkin-change.ts`. Starting the game fires `moth:immersive`, and `MilkmanButton`
leaves the room.

### Greeting and persona

The greeting is one fixed line sent straight to TTS (text to speech), with no LLM call: "Hey Doug, the
Milkman here. What can I do for you?" It drops the name when the account isn't linked to a player.

The prompt calls the assistant by `MILKMAN_PERSONA_NAME` (default `the Milkman`, from
`DEFAULT_PERSONA_NAME` in `apps/agents/milkman/src/milkman/config.py`). The greeting always says "the Milkman".

Before a call, the panel lists what you can ask (`lib/milkman/intro.ts`). Mark in/out and posting show only
for linked players. Check-in shows only for scorekeepers and admins. Only reads, page opens and confirmed
writes are tappable examples (`tap` in `intro.ts`). A tapped example is sent as typed chat once the Milkman
has greeted. A blocked or missing microphone shows how to fix it (`lib/milkman/mic-error.ts`).

### End-of-call note

Just before it leaves, the agent sets its participant attribute `milkman.end` to the reason
(`END_ATTRIBUTE` in `apps/agents/milkman/src/milkman/main.py` and `lib/milkman/ended.ts`; a test keeps them in
step). The panel turns that into "Ended after 30 seconds of quiet", "Ended at the 3-minute limit", "You said
bye", "You ended the call" or "Lost the connection". The note clears when you close the panel.

### Admin step log

Only admins see each tool the agent ran and each request it made to the tab. The steps
between two messages fold into one line ("4 steps · 1 failed") with a dot per step: gold for an agent tool,
blue for a tab request, red for a failure. Tap the line to see each step's arguments and result.

How it's built: the tab already sees transcripts and its own requests. Lookups run in the agent, so after
each batch of tool calls the agent sends a summary on the `milkman.log` text stream
(`apps/agents/milkman/src/milkman/debuglog.py`, outputs cut to 400 characters). The tab builds the log in
`lib/milkman/log.ts` (`chatItems`, `stepResult`). Nothing is stored. Closing the tab loses it.

The audio visualizer in the panel header is the Agents UI bar visualizer
(`components/agents-ui/agent-audio-visualizer-bar.tsx`), added with
`bunx shadcn add @agents-ui/agent-audio-visualizer-bar`. It is kept as shipped and skipped by lint.

## Cost controls

| Control | Value | Where |
| --- | --- | --- |
| Tap to start | No always-on listening. The greeting uses TTS only. | `components/MilkmanButton.tsx` |
| Say bye | The agent says goodbye and leaves. | `end_session` tool |
| Quiet timeout | 30 seconds with nobody talking. | `MILKMAN_IDLE_SECONDS` |
| Call cap | 3 minutes per call. | `MILKMAN_MAX_SECONDS` |
| Browser backstop | 35 seconds quiet, 3 min 10 s total, in case the agent doesn't leave. | `lib/milkman/config.ts` |
| Room limits | Closes 20 seconds after it empties. At most 2 participants. | `app/api/milkman/token/route.ts` |
| Rate limit | 5 calls per 10 minutes and 20 per day, per user. | `lib/milkman/limit.ts` |
| Short answers | 1 to 2 sentences, so TTS stays cheap. | agent prompt |

The rate limit is kept in memory, so each warm Vercel instance counts separately. Treat it as a soft guard
and also set a spend limit in LiveKit Cloud.

Default models, all on LiveKit Inference: `deepgram/nova-3` STT (speech to text), `openai/gpt-4.1-mini` LLM,
and Fish Audio `fishaudio/s2.1-pro` TTS ($15 per 1M characters) with
[expressive mode](https://docs.livekit.io/agents/models/tts/expressive/) on. A typical call uses well under
2 minutes of agent time.

## Change the models or voice

Admins set the STT model, STT language, LLM, TTS model and TTS voice on **`/admin/settings`** (**Settings**
in the admin nav). A change takes effect on the next call, with no agent redeploy.

- Any LiveKit Inference id works. The fields suggest ids checked against the
  [LiveKit Inference model list](https://docs.livekit.io/agents/models/inference/) on 2026-12-04
  (`lib/milkman/models.ts`), plus the voices in [MILKMAN-VOICES.md](./MILKMAN-VOICES.md).
- Choices are stored in the one-row `milkman_settings` table
  (`supabase/migrations/0036_milkman_settings.sql`). Null means "use the env default". The token route reads
  the row and puts the models in the dispatch metadata.
- **Only well-formed ids are accepted:** `provider/model` for models, a language code such as `en` or `en-US`,
  and a bare voice id (no `model:` prefix). Anything else falls back to the env default. The app and the
  agent (`apps/agents/milkman/src/milkman/models.py`) share these patterns, and a test keeps them in step.
- Set language in its own field (default `en`), not as a `:en` suffix on the model id.
- **Test language model** sends one tiny chat request. **Test voice** speaks "Hey, the Milkman here…" with the
  typed model and voice, with LiveKit's silent fallback off so a wrong voice fails instead of quietly using
  another (`lib/milkman/inference-check.ts`). Both are real, billed requests. STT can't be tested here.
- **Fallback during a call.** If a chosen model differs from the env default, the agent passes the default as
  a backup. LiveKit Inference switches STT and TTS server-side; the LLM uses `llm.FallbackAdapter`. A model
  that breaks mid-call falls back instead of ending the call.
- GPT-4.1 mini stays the default LLM even though LiveKit marks it deprecated.
- The cost tracker (`/admin/costs`) needs a price row for any new model, or its usage shows as unpriced.

## Environment variables

### App (Vercel)

| Variable | Default | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_MILKMAN` | unset (off) | `1` turns on the pill and the token route. |
| `MILKMAN_LIVEKIT_URL`, `MILKMAN_LIVEKIT_API_KEY`, `MILKMAN_LIVEKIT_API_SECRET` | the `LIVEKIT_*` values | The Milkman's own LiveKit Cloud project. Set all three or none. If any is set, all three are used together, and a missing one turns the Milkman off. Unset, it shares the voice scorekeeper's project. |
| `MILKMAN_AGENT_NAME` | `milkman` | Must match the agent's `MILKMAN_AGENT_NAME`. |
| `MILKMAN_TOOLS_SECRET` | the Milkman's LiveKit API secret | Signs tool passes. |
| `MILKMAN_TOOLS_URL` | the request origin | Where the agent sends tool calls. Set it when sessions start from a domain the agent can't reach. |
| `LIVEKIT_AGENT_DEPLOYMENT_TARGET` | unset (production) | Set to `staging` on the Vercel staging / Preview environment so the token route dispatches the staging agent. Not the same as `LIVEKIT_AGENT_DEPLOYMENT`, which LiveKit Cloud sets inside the agent container. |

### Agent

See the table in [`apps/agents/milkman/README.md`](../apps/agents/milkman/README.md#configuration). It lists
`MILKMAN_AGENT_NAME`, the model and voice defaults, `MILKMAN_IDLE_SECONDS`, `MILKMAN_MAX_SECONDS`,
`MILKMAN_TOOL_TIMEOUT_MS`, `MILKMAN_PERSONA_NAME`, and `USAGE_INGEST_URL` / `USAGE_INGEST_TOKEN` for the cost
tracker ([`COSTS.md`](./COSTS.md)).

## Set up and deploy

1. **Create a LiveKit Cloud project** for the Milkman, or reuse the voice scorekeeper's.
2. **Set the app's env vars** in Vercel, Preview first: `NEXT_PUBLIC_MILKMAN=1`, plus the three
   `MILKMAN_LIVEKIT_*` vars if the Milkman has its own project. Redeploy the app.
3. **Create the agent** (first time only), from your machine:

   ```bash
   cd apps/agents/milkman
   lk cloud auth
   lk agent create      # registers the agent, writes livekit.toml, builds and deploys production
   ```

   Use the agent name `milkman`, or set `MILKMAN_AGENT_NAME` on both sides. Commit `livekit.toml`.
4. **Try it:** sign in, tap **Milkman**, tap **Start a conversation**, and ask something.

Later deploys, status and logs use the `just` recipes in
[`apps/agents/milkman/README.md`](../apps/agents/milkman/README.md#deploy).

**Gotcha:** the agent's tool calls can't reach Preview deployments behind Vercel Deployment Protection.
Point `MILKMAN_TOOLS_URL` at an unprotected deployment, or test on staging or production.

### Staging

A separate `staging` deployment of the agent needs the LiveKit
[Ship plan or higher](https://livekit.com/pricing). To use it:

1. Deploy it: `lk agent deploy --project moth-milkman --deployment staging` from `apps/agents/milkman/`.
2. Set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel staging / Preview environment. Leave it unset
   on Production.

Staging deploys have no drain period. They disconnect active calls at once. Promote staging to production
with `lk agent promote --project moth-milkman --deployment staging`, or deploy production directly with `just deploy-milkman`.

## Work on it

```bash
just dev            # the app; set NEXT_PUBLIC_MILKMAN=1 in .env.local to show the pill
just dev-milkman    # the agent, waiting for dispatches (needs apps/agents/milkman/.env.local)
just test           # app unit tests, including lib/milkman/*
just test-milkman   # agent lint, format check and unit tests
```

The agent is a separate Python project, excluded from the root `tsconfig.json` and ESLint. See
[`apps/agents/milkman/README.md`](../apps/agents/milkman/README.md) for its setup and LLM turn tests.
