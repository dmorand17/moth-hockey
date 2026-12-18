<p align="center">
  <img src="apps/web/public/moth-logo.png" alt="M.O.T.H Hockey logo" width="140">
</p>

<h1 align="center">M.O.T.H Hockey</h1>

<p align="center">
  <em>Scores, standings and stats for the Mostly Over The Hill hockey league.</em>
</p>

<hr/>

M.O.T.H Hockey is the league's website. Anyone can check scores, standings, stats, schedules and season recaps
without signing in. Players sign in to check in for games, post in the Locker Room and ask the Milkman, a voice
assistant. Scorekeepers score games live from a phone at the rink, by tapping or by voice, and admins run the
league.

It's built for phones first: most people use it at the rink, on the bench or between shifts.

🏒 **Live:** [moth-hockey.vercel.app](https://moth-hockey.vercel.app/) · **Staging:** [moth-hockey-git-staging-doug-morands-projects.vercel.app](https://moth-hockey-git-staging-doug-morands-projects.vercel.app)

![M.O.T.H Hockey home page](docs/images/home.png)

## 🏒 What it does

**Everyone (no sign-in)**

- **Home:** live games first, then your next game (when signed in), upcoming games, latest results, standings, league leaders and the Locker Room board.
- **Standings:** 3-2-1 or 2-1-0 points per season, with tiebreakers (points, fewest penalty minutes, fewest goals against, most goals for, then name).
- **Schedule:** opens at the live or next game. Filter by team with `/schedule?team=<slug>`. Games past their start time without a score show "Awaiting result".
- **Game pages:** box score, play-by-play, an AI-written preview before the game and a recap after it.
- **Teams and players:** rosters with season stats, career stats, awards and captain history.
- **Stats:** season leaders (subs don't count) and all-time stats, with filters for position, regular season or playoffs, and team.
- **Season recap:** champion, AI season report, awards, final standings, leaders, playoffs and a photo and video gallery.
- **Past seasons:** the season picker in the header switches every page to an earlier season.
- **Rules, FAQ and About:** markdown pages that admins edit.
- **Get the app:** add the site to your iPhone or Android home screen so it opens full screen. On Android there's an Install button; on iPhone the page walks you through Share → Add to Home Screen. Share the short link `/install`.

**Players (signed in)**

- **Check in:** tap In or Out for your next game on Home, your account or the game page.
- **Locker Room:** post and reply on the season board and in game threads.
- **Ask the Milkman:** tap the **Milkman** pill (or More → Ask the Milkman) and ask "when is my next game?" or "who leads in goals?". It can open pages, mark you in or out and post for you after you say yes. See [docs/MILKMAN.md](docs/MILKMAN.md).

**Scorekeepers**

- **Live scoring:** a running clock and big GOAL and PENALTY buttons per team, with undo, overtime and shootout.
- **Lineup:** check in who's playing and add subs before or during the game.
- **Voice:** hold to talk and say "Goal Blue twelve, assists seven". See [docs/VOICE-SCOREKEEPER.md](docs/VOICE-SCOREKEEPER.md).
- **Finalize:** lock a game when it's done.
- **Home-screen app:** install the scoring screen on your phone so it opens full screen.

**Captains:** a contact list for every rostered player, and game availability and subs.

**Admins:** teams, players, rosters and schedules; seasons, playoffs and finalizing a season; awards and content pages; editing AI write-ups and the season recap; users and roles; correcting finalized games; exporting players to CSV; AI and voice cost tracking.

Sign-in is by email link or the code in the same email (no passwords). Roles are `player` (everyone), `team_captain`, `scorekeeper` and `admin`. Contact details are never shown publicly.

## 📸 Screenshots

| Standings | Team page |
| :---: | :---: |
| ![Standings table](docs/images/standings.png) | ![Team roster with stats](docs/images/team.png) |
| **Stats** | **Box score** |
| ![League stats](docs/images/stats.png) | ![Game box score](docs/images/boxscore.png) |
| **Season recap** | |
| ![Season recap](docs/images/recap.png) | |

**On a phone:** home with your next game, the Milkman, the season recap and live scoring.

<p align="center">
  <img src="docs/images/home-mobile.png" alt="Home page on a phone" width="200" />
  <img src="docs/images/milkman-mobile.png" alt="The Milkman voice assistant on a phone" width="200" />
  <img src="docs/images/recap-mobile.png" alt="Season recap on a phone" width="200" />
  <img src="docs/images/scorekeeper.png" alt="Live scoring on a phone" width="200" />
</p>

## 🚀 Quick start

You need [bun](https://bun.sh), [just](https://github.com/casey/just) and Docker (for the local database).

```bash
just install     # install dependencies
just db-start    # start local Postgres, Auth and Mailpit
just db-reset    # apply migrations and create the test users
just dev         # http://127.0.0.1:3001
```

To sign in, open [`/login`](http://127.0.0.1:3001/login), enter a test email below, then click the link in
Mailpit at [127.0.0.1:54324](http://127.0.0.1:54324).

| Email | Role |
| --- | --- |
| `admin@moth.test` | admin |
| `scorekeeper@moth.test` | scorekeeper |
| `player@moth.test` | player |

Want a season full of games? Run `just seed-sample 5`. More in [docs/LOCAL-TESTING.md](docs/LOCAL-TESTING.md).

## 🧰 Commands

Run `just` from the repo root to list everything. The common ones:

| Command | Does |
| --- | --- |
| `just dev` | Dev server on port 3001 |
| `just dev-lan` | Dev server you can open from a phone on the same Wi-Fi |
| `just check` | Lint and unit tests (run before opening a PR) |
| `just build` | Production build |
| `just db-reset` | Rebuild the local database |
| `just db-migration <name>` | Create a migration |
| `just db-types` | Regenerate database types |
| `just dev-scorekeeper` / `just dev-milkman` | Run a voice agent locally |

## 🌿 How changes ship

1. Branch off `staging`.
2. Open a PR into `staging`. Merging it deploys the staging site.
3. When ready to release, open a "Staging to Prod" PR (`/staging-to-prod`). Merging it deploys production.
4. Tag the release (`/create-release`).

Never merge a feature branch straight into `main`. Details, including database migrations: [docs/RELEASING.md](docs/RELEASING.md).

## 🧱 Tech stack

| Part | Uses |
| --- | --- |
| Web app | Next.js 16 (App Router) and React 19, TypeScript, Tailwind v4, in `apps/web/` |
| Data and sign-in | Supabase (Postgres and Auth) |
| AI write-ups | OpenRouter |
| Voice | LiveKit Agents (Python): the scorekeeper in `apps/agents/scorekeeper/`, the Milkman in `apps/agents/milkman/` |
| Photos and video | Vercel Blob |
| Hosting | Vercel and Supabase cloud |
| Tooling | bun, just |

Next.js 16 and React 19 changed a lot. Read [CLAUDE.md](CLAUDE.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before writing code.

## 📚 Docs

| Doc | Read it to |
| --- | --- |
| [PRODUCT.md](PRODUCT.md) | Understand who the app is for and how it should sound |
| [DESIGN.md](DESIGN.md) | Follow the visual system ("The Rink Scoreboard") |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Find your way around the code |
| [DATABASE.md](docs/DATABASE.md) | Look up tables, security rules and migrations |
| [DEVELOPMENT.md](docs/DEVELOPMENT.md) | Set up, add a migration, add an env var |
| [LOCAL-TESTING.md](docs/LOCAL-TESTING.md) | Run locally and sign in as a test user |
| [SUPABASE.md](docs/SUPABASE.md) | Use the Supabase CLI and push migrations |
| [RELEASING.md](docs/RELEASING.md) | Ship staging to production and tag a release |
| [OPERATIONS.md](docs/OPERATIONS.md) | Reset staging data, keep Supabase awake, deploy agents |
| [MILKMAN.md](docs/MILKMAN.md) | Use, configure or deploy the Milkman |
| [VOICE-SCOREKEEPER.md](docs/VOICE-SCOREKEEPER.md) | Score by voice, or turn it on |
| [MCP.md](docs/MCP.md) | Let an AI client score a game |
| [COSTS.md](docs/COSTS.md) | Track AI and voice costs |
| [EMAIL.md](docs/EMAIL.md) | Fix sign-in email limits with custom SMTP |
| [adr/](docs/adr/README.md) | Read past design decisions |
| [initial-build/PLAN.md](docs/initial-build/PLAN.md) | See the original build plan |

## 🗺️ Roadmap

Next up: a box score that updates live as the scorekeeper scores, without a refresh.

## 📄 License

[MIT](LICENSE)
