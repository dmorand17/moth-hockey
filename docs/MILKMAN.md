# The Milkman (voice assistant)

A voice-only, read-only assistant for **signed-in** members. Tap **Ask the Milkman**, say
"when is my next game?" or "who's leading in goals?", and hear a one- or two-sentence answer. There is
no text chat and it never writes data. It is off until `NEXT_PUBLIC_MILKMAN=1` is set.

## How it works

```
signed-in browser ──POST /api/milkman/token──▶ Next.js (Supabase session required, else 401)
      │                                          └─ mints a 2-min LiveKit token for a random room
      │                                             `milkman-<uuid>`, dispatches agent `milkman`
      │                                             with metadata { userId, playerId, playerName,
      │                                             toolPass, toolsUrl }
      └──── LiveKit room (mic ⇄ agent audio) ────▶ agent-milkman/ (Node, LiveKit Agents JS)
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

## Tools (read-only)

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

## Cost controls

- Tap to start, no always-on listening. The agent greets with TTS only (no LLM call).
- Agent leaves after **60 s** with nobody talking (`MILKMAN_IDLE_SECONDS`) and always after **4 min**
  (`MILKMAN_MAX_SECONDS`). The browser enforces the same limits (`lib/milkman/config.ts`), and the room
  closes 20 s after it empties and holds at most 2 participants.
- Token route rate limit **per user id**: 5 sessions per 10 minutes and 20 per day
  (`lib/milkman/limit.ts`). It is in memory, so on Vercel each warm instance counts separately. Treat it as
  a soft guard and also set a spend limit in LiveKit Cloud.
- Small defaults: `deepgram/nova-3` STT, `openai/gpt-4.1-mini`, `cartesia/sonic-3` (LiveKit Inference).
  Answers are 1 to 2 sentences, so TTS usage stays small. Typical session: well under 2 minutes of agent time.

## Environment variables

App (Vercel):

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_MILKMAN` | `1` turns the button and token route on. Unset in prod until you're ready. |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | From the LiveKit Cloud project (shared with the voice scorekeeper if it's enabled). |
| `MILKMAN_AGENT_NAME` | Optional, default `milkman`. |
| `MILKMAN_TOOLS_SECRET` | Optional. Signs tool passes. Defaults to `LIVEKIT_API_SECRET`. |
| `MILKMAN_TOOLS_URL` | Optional origin for the agent's tool calls. Defaults to the request origin. Set it to the production URL if sessions start from a domain the agent can't reach. |

Agent (`agent-milkman/`, LiveKit Cloud injects the `LIVEKIT_*` ones):
`MILKMAN_AGENT_NAME`, `MILKMAN_STT_MODEL`, `MILKMAN_STT_LANGUAGE`, `MILKMAN_LLM_MODEL`,
`MILKMAN_TTS_MODEL`, `MILKMAN_TTS_VOICE`, `MILKMAN_IDLE_SECONDS`, `MILKMAN_MAX_SECONDS`,
`MILKMAN_TOOL_TIMEOUT_MS`. See `agent-milkman/README.md`.

## Deploy

1. Create or reuse a LiveKit Cloud project. Add the three `LIVEKIT_*` vars and `NEXT_PUBLIC_MILKMAN=1`
   in Vercel (Preview first), and redeploy.
2. Deploy the agent:
   ```bash
   cd agent-milkman
   lk cloud auth
   lk agent create      # first time: registers the agent, writes livekit.toml, builds, deploys
   lk agent deploy      # later changes
   lk agent logs
   ```
   Use the agent name `milkman` (or set `MILKMAN_AGENT_NAME` on both sides).
3. Sign in, tap **Ask the Milkman**, and ask something.

Preview deployments behind Vercel Deployment Protection can't be reached by the agent's tool calls.
Point `MILKMAN_TOOLS_URL` at an unprotected deployment, or test on staging/prod.

## Working on it

```bash
bun run test                                  # includes lib/milkman/*
cd agent-milkman && pnpm install && pnpm typecheck && pnpm test
```

The agent is a separate package (excluded from the root `tsconfig.json` and ESLint).
