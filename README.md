# M.O.T.H Hockey

## Overview

**M.O.T.H Hockey** ("Mostly Over The Hill") is a league-management web app. It gives everyone public scores, standings, and stats,
while the people who run the league get live scoring and admin tooling behind a login.

It is **mobile-first** by design — most users are on a phone at the rink, on the bench, or between
shifts — with a flat dark theme, per-team accent colors, and a bottom tab bar on phones. Pages are server-rendered from
Supabase, and player/goalie stats are derived at query time from the game event log rather than
stored as aggregates.

🏒 **Live:** [moth-hockey.vercel.app](https://moth-hockey.vercel.app/)

![M.O.T.H Hockey home page](docs/images/home.png)

## Environments

| Environment | URL |
| ----------- | --- |
| Production | [https://moth-hockey.vercel.app](https://moth-hockey.vercel.app) |
| Staging | [https://moth-hockey-git-staging-doug-morands-projects.vercel.app](https://moth-hockey-git-staging-doug-morands-projects.vercel.app) |

## Features

### Public (no login)

| Feature             | What it does                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| **Home**            | Live games first (a full-width live score card on phones), then upcoming games and recent results, standings, league leaders (final regular-season games, matching /stats), and the Locker Room board. |
| **Season picker**   | A season dropdown in the site header switches Home, team pages, Standings, Schedule and Stats to a past season. The choice lasts for the browser session; a `?season=<id>` link overrides it. |
| **Standings**       | Per-season point system (3-2-1 or 2-1-0) with full tiebreakers (pts → fewest PIM → fewest goals against → most goals for, then team name). |
| **Team pages**      | Per-team roster grouped by forwards / defense / goalies with each player's season stats, plus team record, schedule, and a captain badge. Past-season teams open via `?season=<id>`. |
| **Schedule**        | Full season schedule that opens at the live or next game, with a shareable team filter (`/schedule?team=<slug>`), and playoff round chips. Scheduled games past their start time show "Awaiting result". |
| **Game pages**      | Box score with goal and penalty-shot log (OT and shootout), a projected line and AI-written preview before the game, and an AI recap after it. |
| **Player profiles** | Career stats per season plus all-time totals, interactive award badges, and captain history.     |
| **Stats**           | Season leaders (points, goals, assists, penalties, goalies; subs don't count toward leaders) and paginated all-time stats. |
| **Season recap**    | `/seasons/<slug>/recap` (and `/recap` for the latest): champion and a lead photo, an AI-written season report, awards, final standings, leaders, highlights, a separate playoffs section, and a photo/video gallery with a full-screen viewer (swipe, pinch/double-tap zoom). Jump links at the top; shareable, with a link-preview image. |
| **Locker Room**     | Season message board on the home page, plus per-game threads.                                    |
| **Content pages**   | Markdown-powered rules, FAQ, and league info, editable by admins.                                |

### Players (signed in)

| Feature             | What it does                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| **Check-in**        | Mark yourself in or out for the next game from the "Your next game" card at the top of Home, your account or the game page. While your team is playing, the Home card shows the live score instead. |
| **Locker Room posts** | Post and reply on the season board and game threads (account must be linked to a player).      |
| **Ask the Milkman** | Voice-only assistant for signed-in members, opened from the solid ice **Milkman** pill (or More → Ask the Milkman) that shows a short intro before you start: "when is my next game?", "who leads in goals?". Can open pages, mark you in or out and post to the board after a spoken or tapped yes. The live call reads like a chat with mute and a countdown before it ends, shrinks so a page it opens shows, and the panel says why a call ended and what it changed; tap an example to ask without talking first; off until `NEXT_PUBLIC_MILKMAN=1` ([docs](docs/MILKMAN.md)). |

### Scorekeeper

| Feature             | What it does                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| **Roster check-in** | Pre-game check-in of who's playing, including adding subs. Can be done by voice with the Milkman, with each change highlighted and undoable ([docs](docs/MILKMAN.md#pre-game-check-in-scorekeepers-and-admins)). |
| **Live lineup**     | **Edit lineup** on the live screen opens a sheet over the game: each in/out switch and added sub saves right away, and voice stays connected. |
| **Home-screen app** | Installable as a PWA so the scoring view opens full-screen from the phone's home screen.          |
| **Live scoring**    | Mobile-first scoring UI with a sticky running clock and GOAL / PENALTY-SHOT flows, each with UNDO. |
| **OT & shootout**   | Sudden-death overtime and shootout sub-flows.                                                    |
| **Finalize**        | Lock a game once it's complete. Finalized games can no longer be edited by scorekeepers.          |
| **Voice (beta)**    | Push-to-talk scoring: hold the button (or Space), say a goal or penalty, release. Behind a flag. See [Voice scorekeeper](#voice-scorekeeper-beta). |
| **MCP (beta)**      | Remote MCP server so an AI client can record goals and penalties. Behind a flag. See [Scorekeeping MCP server](#scorekeeping-mcp-server-beta). |

### Captain

| Feature               | What it does                                                                  |
| --------------------- | ----------------------------------------------------------------------------- |
| **Contact directory** | Email and phone for every rostered player, grouped by team.                   |
| **Availability & subs** | Manage who's in or out for a game and line up subs ahead of time.          |

### Admin

| Feature                | What it does                                                                  |
| ---------------------- | ----------------------------------------------------------------------------- |
| **League data CRUD**   | Create and edit teams, players, rosters, and the schedule.                    |
| **Export players**     | Download the filtered players list as a CSV (`moth-players-YYYY-MM-DD.csv`). Pick columns first; names only unless others are selected. |
| **Season management**  | Round-robin generation, season activation, and playoff seeding.               |
| **Finalize a season**  | Lock in season totals and awards once the playoffs end; the season recap links from here. |
| **Content & awards**   | Edit the markdown content pages and assign per-season player awards.          |
| **AI write-ups**       | Edit or hide the AI-written game previews and recaps.                         |
| **Season recap**       | Generate, edit and publish the AI season report; upload, caption, reorder and delete gallery photos, videos and PDFs (stored in Vercel Blob). The first photo leads the recap. |
| **Users & roles**      | Link signups to players and assign roles (scorekeeper, admin, etc.).          |
| **Edit finalized games** | Correct events and availability (in/out) on games scorekeepers have already locked. |

## Roles

Auth is passwordless **magic-link** only — players sign in once or twice a season.

| Role           | How it's assigned                       | Can do                                                                          |
| -------------- | --------------------------------------- | ------------------------------------------------------------------------------- |
| `player`       | Default for every signup                | Browse public pages; edit own profile; check in for games; post in the Locker Room.                                          |
| `team_captain` | Derived from the `team_captains` table  | All player abilities + the contact directory and game availability / subs.     |
| `scorekeeper`  | Assigned by an admin                    | All player abilities + live scoring (`/score`). Cannot edit finalized games.    |
| `admin`        | First one promoted by hand; rest via UI | Everything — full CRUD, season management, awards, and role assignment.          |

Contact info (email/phone) is never exposed on public pages; RLS limits reads to self, admins, and captains.

## Voice scorekeeper (beta)

Push-to-talk scoring on the live scorekeeper page, built on [LiveKit Agents](https://docs.livekit.io/agents/).
It works like a walkie-talkie: under **Use your voice**, tap **Start**, then hold the round push-to-talk
button (or hold Space on a keyboard), say one event, and release. The agent records it and reads it back, for example
"Blue goal, 12 Morand, from 7 Avenia. Blue 2, Yellow 1."

Things you can say: "Goal Blue twelve, assists seven and twenty-two", "Penalty Yellow nine, tripping,
Avenia shot, saved", "Start the period", "Stop the clock", "Resume the clock", "End of period",
"Undo that", "Pull up the lineup" (opens the lineup sheet), "Blue twelve is out", "Garvin's back in", "Add sub Jordan Lee for Yellow on defense". A lineup change opens the lineup sheet first, so you see it happen. A sub the league
doesn't have yet is created as a new player after you confirm the name. If a name or number matches more than one player, or a detail is missing ("Penalty",
"Goal Blue", a goal with no assists said), the agent asks, and nothing is written until you answer.
Say "unassisted" or "no" when there was no assist.

How it fits together:

- `components/VoiceControl.tsx` joins the room `moth-game-<gameId>-<session>` with a token from
  `POST /api/voice/token` (admin or scorekeeper, live games only). The token dispatches the agent by
  name ([explicit dispatch](https://docs.livekit.io/agents/server/agent-dispatch/)).
- The mic is published but muted. A press unmutes it and calls the agent's `start_turn` RPC; a
  release mutes it and calls `end_turn`, which commits the turn
  ([manual turn control](https://docs.livekit.io/agents/logic/turns/#manual)). Nothing is sent or
  transcribed between presses.
- The agent (`agent/`, Python) turns speech into tool calls. Each tool is an
  [RPC](https://docs.livekit.io/transport/data/rpc/) back to the scorekeeper tab, which resolves names
  and numbers (`lib/voice/resolve.ts`) and runs the normal server actions under the signed-in
  scorekeeper's session (`lib/voice/commands.ts`). The agent never gets database access.
- Events are stamped with the clock at the moment the button was pressed.
- Voice pauses after 3 minutes without a press, or 2 minutes with the page hidden: the page
  leaves the room and the agent leaves with it, so agent minutes stop. Tap the mic to reconnect.
- The panel uses LiveKit's `BarVisualizer` (agent audio and state), `useVoiceAssistant`,
  `RoomAudioRenderer`, and `StartAudio` (for iOS autoplay). The hold-to-talk button stays custom.
- A short synthesized chirp plays when the mic opens, and a softer lower one when it closes
  (Web Audio, not a trademarked sample). A Chirp on/off control is saved in `localStorage`.
  The chirp plays while the published mic is muted, with a short delay before unmute.
- The **?** button on the live panel opens **What can I say?**: example commands for goals,
  penalties, the clock, the lineup and undo (`lib/voice/help.ts`). A test fails if a voice tool
  has no example.
- After a successful write the agent speaks a short rink call ("Goal's in.", "Penalty's in.",
  "Puck's dropped.", "Clock's stopped.", "Scratched that."). Questions and errors are spoken in
  full. The on-screen caption and event list still show the details.

### Setup

1. Create a LiveKit Cloud project (the free Build plan is enough to try it).
2. Deploy the agent from `agent/`. See [`agent/README.md`](agent/README.md).
3. Set these on Vercel (Preview first), then redeploy:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_VOICE_SCOREKEEPER` | `1` shows the voice panel. Unset or anything else hides it, and the token route answers 404. |
| `LIVEKIT_URL` | `wss://<project>.livekit.cloud` |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | From LiveKit Cloud → Settings → API keys. Server-only. |
| `LIVEKIT_AGENT_NAME` | Optional. Defaults to `moth-scorekeeper`. Must match the agent's `LIVEKIT_AGENT_NAME`. |

Jersey numbers come from the season roster (`team_players.jersey_number`). Names work without them.

## Scorekeeping MCP server (beta)

`/api/mcp` is a remote [MCP](https://modelcontextprotocol.io) server (Streamable HTTP, stateless,
built with [`mcp-handler`](https://github.com/vercel/mcp-handler)). An AI client such as Claude or
Cursor can use it to score a live game.

Tools: `list_games`, `select_game`, `get_game_state`, `record_goal`, `record_penalty`,
`start_period`, `advance_period`, `pause_clock`, `resume_clock`, `undo_last_event`.

- Players are matched by number or name with the same code as voice (`lib/voice/resolve.ts`), and
  ambiguous matches come back as a question instead of a write.
- Writes go through `lib/scoring/live.ts`, the same functions the scorekeeper's buttons use, and
  only live games can be changed.
- The server keeps no session. Every tool takes an optional `game_id`. Without one it uses the only
  live game. `select_game` finds a game id by team names.
- There is no running clock on the server. `record_goal` and `record_penalty` take optional `period`
  and `clock` ("mm:ss") and default to the game's last saved clock. `pause_clock` / `start_period` /
  `resume_clock` save a clock you pass; the running clock stays on the scorekeeper screen.

### Setup

| Variable | Value |
| --- | --- |
| `MCP_ENABLED` | `1` turns the endpoint on. Otherwise `/api/mcp` answers 404. |
| `MCP_API_TOKEN` | A random secret of at least 32 characters, for example `openssl rand -hex 32`. Every request needs `Authorization: Bearer <token>`. |

The token gives scorekeeper powers on live games and nothing else. It is one shared token (v1).
Rotate it by changing the env var and redeploying. Per-user hashed tokens with an admin page are a
possible next step. The route uses the service-role client only after the token check.

### Connect a client

Claude Code:

```bash
claude mcp add --transport http moth https://moth-hockey.vercel.app/api/mcp \
  --header "Authorization: Bearer $MOTH_MCP_TOKEN"
```

Cursor (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "moth": {
      "url": "https://moth-hockey.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_API_TOKEN>" }
    }
  }
}
```

Claude Desktop, or any stdio-only client, through `mcp-remote`:

```json
{
  "mcpServers": {
    "moth": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://moth-hockey.vercel.app/api/mcp",
               "--header", "Authorization: Bearer <MCP_API_TOKEN>"]
    }
  }
}
```

Use a preview URL while testing on staging.

### Using the MCP server from the voice agent instead of browser RPC

LiveKit Agents can load tools from a remote MCP server
([docs](https://docs.livekit.io/agents/logic/tools/mcp/)). The agent could replace its RPC tools with
an MCP server at `https://moth-hockey.vercel.app/api/mcp` with a bearer token (`livekit-agents[mcp]`;
see the docs for the current Python API), limited to `get_game_state`, `record_goal`,
`record_penalty`, `advance_period` and `undo_last_event`. Trade-offs
before switching: the agent would hold a scorekeeper-level secret; writes would no longer carry the
scorekeeper's own session; the browser's running clock would not be visible, so the agent would have
to pass `clock` itself; and the scorekeeper screen would only see new events after a refresh. Browser
RPC stays the default because it has none of these gaps. MCP would let voice work without the
scorekeeper page open.

## Tech stack

- **Next.js 16.2.6** (App Router) + **React 19.2.4** — server-first React Server Components.
- **TypeScript** — path alias `@/*` → repo root.
- **Tailwind v4** — configured in `app/globals.css`, not `tailwind.config.*`.
- **Supabase** — Postgres + Auth.
- **OpenRouter** — LLM calls for the AI game previews, recaps and season reports.
- **Vercel Blob** — season recap photos, videos and PDFs (direct browser uploads).
- **bun** — package manager and runtime.
- Deployed on **Vercel + Supabase cloud** (free tiers, ~$0/month).

> Next.js 16 and React 19 have breaking changes vs. older versions. See [`CLAUDE.md`](CLAUDE.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) before writing code.

## Getting started

Requires [bun](https://bun.sh) and the [Supabase CLI](https://supabase.com/docs/guides/cli) (run via `bunx`).

```bash
bun install
bunx supabase start      # local Postgres + Auth + Mailpit
bunx supabase db reset   # apply migrations + reseed the test users
bun dev                  # http://127.0.0.1:3001
```

Sign in with a magic link: open [`/login`](http://127.0.0.1:3001/login), enter one of the seeded
emails below, then open Mailpit at [http://localhost:54324](http://localhost:54324) and click the link.
`supabase db reset` recreates these accounts every time.

| Email                   | Role          |
| ----------------------- | ------------- |
| `admin@moth.test`       | `admin`       |
| `scorekeeper@moth.test` | `scorekeeper` |
| `player@moth.test`      | `player`      |

See [`docs/LOCAL-TESTING.md`](docs/LOCAL-TESTING.md) for full local dev and testing details.

## Commands

- `bun dev` — start the dev server on port 3001
- `bun run dev:lan` — dev server reachable from a phone on the same Wi-Fi
- `bun run build` — production build
- `bun start` — run the production build
- `bun run lint` — ESLint
- `bun run test` — unit tests (`bun test` over the pure modules in `lib/`)

A [`justfile`](justfile) wraps these plus the common Supabase commands — run `just` to list them.

## Git workflow

`main` is the production line; `staging` is the pre-production line that the staging
deployment tracks. **All work flows through `staging` first, then gets promoted to
`main`** — never merge a feature branch straight into `main`, or the two branches
drift apart.

1. **Branch off `staging`:** `git checkout staging && git pull && git checkout -b fix/my-change`
2. **Open a PR into `staging`.** Review, then merge.
3. **Promote:** open a PR from `staging` → `main`. Merging it ships to production.
4. **Re-sync:** after the promotion merges, update `staging` so it isn't left behind:
   `git checkout staging && git merge origin/main`

This keeps `main` and `staging` from diverging — every change lands on `staging`
before `main`, and `staging` is brought back level right after each promotion.
See [`docs/RELEASING.md`](docs/RELEASING.md) for tagging releases.

## Screenshots

|                    Standings                    |                Team page                |
| :---------------------------------------------: | :-------------------------------------: |
|  ![Standings table](docs/images/standings.png)  | ![Team roster with stats](docs/images/team.png) |
|                   **Stats**                     |               **Box score**             |
|     ![League stats](docs/images/stats.png)      | ![Game box score](docs/images/boxscore.png) |
|                **Season recap**                 |                                         |
|     ![Season recap](docs/images/recap.png)      |                                         |

**On a phone** — home, season recap, and the scorekeeper's live scoring view (running clock, per-team GOAL / PENALTY controls, and a tap-to-edit event log).

<p align="center">
  <img src="docs/images/home-mobile.png" alt="Home page on a phone" width="240" />
  <img src="docs/images/recap-mobile.png" alt="Season recap on a phone" width="240" />
  <img src="docs/images/scorekeeper.png" alt="Scorekeeper live scoring on a phone" width="240" />
</p>

## Status & roadmap

The MVP is live in production. Releases are tagged on GitHub; the original build plan is in
[`docs/initial-build/PLAN.md`](docs/initial-build/PLAN.md).

**Shipped:** public site, magic-link signup + roles, admin CRUD, full scorekeeper scoring, derived
stats/standings, game previews with projected lines, AI game write-ups, availability and subs,
the Locker Room board, season finalization with all-time stats, the season recap page with an
AI season report and a photo/video gallery, and the mobile-first layout with a bottom tab bar.

**Next:**

- Realtime box score — `/games/[id]` updating live from scorekeeper input.

## Documentation

Project docs live in [`docs/`](docs/README.md):

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — stack, directory layout, data flow, Supabase client split, auth & roles.
- [DATABASE.md](docs/DATABASE.md) — schema, enums, RLS, helper functions, and triggers.
- [DEVELOPMENT.md](docs/DEVELOPMENT.md) — dev workflow, the Supabase migrations loop, and conventions.
- [LOCAL-TESTING.md](docs/LOCAL-TESTING.md) — run locally, sign in as the seeded test users, and preview the mobile layout.
- [SUPABASE.md](docs/SUPABASE.md) — Supabase CLI reference: local stack, migrations, pushing to cloud.
- [RELEASING.md](docs/RELEASING.md) — branch model, migration pushes, and release tagging.
- [MILKMAN.md](docs/MILKMAN.md) — the Milkman voice assistant: design, env vars, cost controls, deploy.
- [OPERATIONS.md](docs/OPERATIONS.md) — ops runbook: refresh staging seed data, load a season.
- [COSTS.md](docs/COSTS.md) — admin cost tracker for LiveKit/AI usage.
- [EMAIL.md](docs/EMAIL.md) — auth email / custom SMTP setup.
- [initial-build/PLAN.md](docs/initial-build/PLAN.md) — the master build plan and living source of truth.
- [adr/](docs/adr/README.md) — Architecture Decision Records.
