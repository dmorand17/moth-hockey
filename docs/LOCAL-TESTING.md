# Local Testing

This guide runs M.O.T.H Hockey on your machine against a local Supabase stack and signs you in as a test user. Read it when you set up a new checkout or need to test as an admin, scorekeeper or player.

Sign-in has no passwords. You enter an email, and the sign-in link lands in Mailpit, a local inbox that catches every email the stack sends.

## Before you start

Install these once:

| Tool | Install | Why |
| --- | --- | --- |
| [bun](https://bun.sh) | see the site | Package manager and script runner |
| [just](https://github.com/casey/just) | `brew install just` | Runs the repo's common commands |
| Docker | Docker Desktop or similar | Runs the local Supabase containers |
| Supabase CLI | `brew install supabase/tap/supabase` | Optional: `just` calls it through `bunx supabase` |

Docker must be running before you start the stack.

## Run the app locally

1. Install dependencies:

   ```bash
   just install
   ```

2. Start local Supabase (Postgres, Auth, Studio and Mailpit). The first run downloads images and takes a few minutes.

   ```bash
   just db-start
   ```

3. Create your env file, then fill in the keys from `just db-status` (see [Environment variables](#environment-variables)):

   ```bash
   cp apps/web/.env.example apps/web/.env.local
   just db-status
   ```

4. Apply migrations and load the seed data. This wipes the local database.

   ```bash
   just db-reset
   ```

5. Optional: load a played season so standings and stats fill in.

   ```bash
   just seed-sample 5
   ```

6. Start the app:

   ```bash
   just dev
   ```

7. Open http://127.0.0.1:3001.

Use `127.0.0.1`, not `localhost`. The two are different cookie hosts, and mixing them loses your session (see `app/auth/callback/route.ts`).

When you're done, stop the containers with `just db-stop`.

## Sign in as a test user

1. Open http://127.0.0.1:3001/login.
2. Enter one of the [test user](#test-users) emails, such as `admin@moth.test`, and submit.
3. Open Mailpit at http://127.0.0.1:54324 and open the newest email.
4. Click **Sign in** in the email.
5. On the confirm page (`/auth/confirm`), tap **Sign in**. You land on `/account`, signed in.

Or type the code from the same email into the box on the Check-your-email panel and tap **Sign in with code**.

To switch users, sign out and repeat with another email.

Each link works once and expires soon. Always use the newest email. If a link seems dead, request a new one.

The login form only sends links to accounts that already exist. A mistyped email gets no message and no error.

## Test users

`supabase/seed.sql` creates three accounts. `just db-reset` recreates them with the same IDs every time.

| Email | Role | Linked player | What to try |
| --- | --- | --- | --- |
| `admin@moth.test` | `admin` | Doug Morand | Everything: `/admin`, scoring games, captain contacts |
| `scorekeeper@moth.test` | `scorekeeper` | none | Live scoring at `/score/<gameId>`. Some actions still need admin. |
| `player@moth.test` | `player` | Wayne Gretzky | Public pages, own account, the IN/OUT toggle, the message board |

A linked player is what makes "my team", "my stats" and the IN/OUT toggle work. The scorekeeper is unlinked on purpose so you can see the "not linked" state.

Roles are checked in `lib/auth.ts` (`requireRole`, `getSessionIfRole`). The `team_captain` role isn't seeded. It unlocks `/captains/contacts` and contact info on player profiles.

## Local URLs

`just db-status` prints these and the local keys.

| Service | URL |
| --- | --- |
| App | http://127.0.0.1:3001 |
| Supabase API | http://127.0.0.1:54321 |
| Studio (database UI) | http://127.0.0.1:54323 |
| Mailpit (email inbox) | http://127.0.0.1:54324 |
| Postgres | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

## Reset the database

```bash
just db-reset
```

This reapplies every migration and reruns `supabase/seed.sql`. It wipes all data, including users, then brings back the three test users. Run it after you pull new migrations or when you want a clean slate.

## Load a sample season

`just seed-sample` fills the current season with teams, rosters and a played schedule:

```bash
just seed-sample 5              # 5 teams: one team has a bye each week
just seed-sample 4              # 4 teams: no byes
just seed-sample 5 --complete   # a finished season, playoffs included
```

Each run creates:

- 4 or 5 teams, each with 6 forwards, 2 defense, 1 goalie and a captain.
- A 10-week schedule with 2 games a night, plus empty playoff games.
- Results for the first 7 weeks: scores, goals and appearances.

That fills `/standings`, `/stats`, `/schedule` and player profiles. Use 5 teams to see bye weeks.

With `--complete`, every regular-season week and the full playoff bracket are played. You can then finalize the season at `/admin/seasons/<id>/finalize` and view `/recap`.

You can rerun it. It clears the season's games, rosters and stats first. Run `just db-reset` to go back to the base seed. The local stack must be running.

## Look at the data

- **Studio:** http://127.0.0.1:54323. Browse and edit tables, run SQL, see auth users.
- **psql:**

  ```bash
  psql postgresql://postgres:postgres@127.0.0.1:54322/postgres
  ```

## Check the mobile layout

Most members use the site on a phone, so check every UI change at phone width first.

1. Open http://127.0.0.1:3001 in Chrome.
2. Open DevTools (`Cmd+Option+I`).
3. Turn on device mode (`Cmd+Shift+M`).
4. Pick a phone such as **iPhone 12 Pro** (390×844) and reload.

At 390px wide, check that:

- The page doesn't scroll sideways. Wide tables may scroll inside their own box.
- Buttons and links are at least 44px tall.
- The sticky header doesn't cover a heading when you jump to an anchor.

In Safari, turn on **Settings → Advanced → Show features for web developers**. Then use **Develop → Enter Responsive Design Mode** (`Cmd+Option+R`).

## Test on your phone

`just dev` only accepts connections from your computer. To open the app from a phone on the same Wi-Fi:

```bash
just dev-lan
```

It prints the URL to open on the phone, such as `http://192.168.68.57:3001`. It differs from `just dev` in two ways:

- The app listens on all network interfaces (`0.0.0.0`).
- It points `NEXT_PUBLIC_SUPABASE_URL` at your computer's Wi-Fi IP. On the phone, `127.0.0.1` means the phone itself.

It finds the IP on its own. If it picks the wrong one, pass it: `apps/web/scripts/dev-lan.sh --ip 192.168.68.57`. It doesn't change `.env.local`.

Limits:

- **Sign in with the code.** Sign-in links use `site_url` from `supabase/config.toml` (`http://127.0.0.1:3001`), so on a phone they point at the phone. Type the code from the email on the phone instead.
- **Some networks block it.** Guest and corporate Wi-Fi often stop devices from reaching each other. Use device mode on your computer instead.
- **Data missing?** macOS may be blocking incoming connections to Supabase. Allow them when asked, or test from your computer with `curl http://<your-lan-ip>:54321/rest/v1/`.

## Run the voice agents (optional)

The voice scorekeeper (`apps/agents/scorekeeper/`) and the Milkman (`apps/agents/milkman/`) are Python projects. They run on your machine and connect to LiveKit Cloud. You need [uv](https://docs.astral.sh/uv/) and a LiveKit project.

1. Give each agent its own env file, then fill in `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`:

   ```bash
   cp apps/agents/scorekeeper/.env.example apps/agents/scorekeeper/.env.local
   cp apps/agents/milkman/.env.example apps/agents/milkman/.env.local
   ```

2. Turn the features on in the app's `apps/web/.env.local`:

   ```bash
   NEXT_PUBLIC_VOICE_SCOREKEEPER=1
   NEXT_PUBLIC_MILKMAN=1
   LIVEKIT_URL=...
   LIVEKIT_API_KEY=...
   LIVEKIT_API_SECRET=...
   LIVEKIT_AGENT_NAME=moth-scorekeeper-dev   # must match apps/agents/scorekeeper/.env.local
   MILKMAN_AGENT_NAME=milkman                # must match apps/agents/milkman/.env.local
   ```

   Give the scorekeeper a `-dev` name in both files. Otherwise a deployed agent with the default name (`moth-scorekeeper`) can take your local sessions.

   If the Milkman has its own LiveKit project, also set `MILKMAN_LIVEKIT_URL`, `MILKMAN_LIVEKIT_API_KEY` and `MILKMAN_LIVEKIT_API_SECRET` to the values in `apps/agents/milkman/.env.local`. If not, the Milkman uses the `LIVEKIT_*` project.

   Each agent must use the same LiveKit project the app uses for it, or it never joins the call.

3. With the stack running, start each in its own terminal:

   ```bash
   just dev
   ```

   ```bash
   just install-scorekeeper && just dev-scorekeeper
   ```

   ```bash
   just install-milkman && just dev-milkman
   ```

   Wait for each agent to log `registered worker` with the name you set.

4. Try them. Allow the microphone when the browser asks.
   - **Scorekeeper:** sign in as admin or scorekeeper. Open a game's `/score/<gameId>`, hold the talk button and say "Goal Blue twelve". The goal shows in the event log.
   - **Milkman:** sign in as the player. Tap **Milkman** (bottom right, or More → Ask the Milkman), then **Start a conversation**. Ask "When's my next game?" or say "Mark me out", then "yes". The IN/OUT toggle changes.
   - **Check-in by voice:** sign in as admin or scorekeeper and open a scheduled game's `/score/<gameId>`. Tap **Milkman** and say "Blue twelve is out" (use a real team and number). Then "add sub <a league player> for <team> at forward", then "that's everyone". The list updates as you talk. Nothing saves until you tap **Start game**, which also hangs up the Milkman.
   - **Live lineup:** on the live screen, tap **Edit lineup**. Changes save right away. With voice on, say "<player> is out" or "<player>'s back in" and the open sheet updates.

Tool calls and errors show in the agent terminals. Both agents have tests that don't need the app: `just test-scorekeeper` and `just test-milkman`.

## Environment variables

Copy `apps/web/.env.example` to `apps/web/.env.local`. Take the local values from `just db-status`.

| Variable | Local value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The `Publishable` key |
| `SUPABASE_SECRET_KEY` | The `Secret` key. Server only. Used by the write-up cron and season finalize. |
| `NEXT_PUBLIC_SITE_URL` | Optional. Base URL for OpenGraph links. |
| `OPENROUTER_API_KEY` | Your OpenRouter key, for AI game write-ups and season reports |
| `WRITE_UP_MODEL`, `WRITE_UP_FALLBACK_MODEL` | Optional. Override the write-up models. |
| `RECAP_SUMMARY_MODEL`, `RECAP_SUMMARY_FALLBACK_MODEL` | Optional. Season report models. Default to the write-up models. |
| `CRON_SECRET` | Any string. The cron sends it as `Authorization: Bearer`. |
| `BLOB_READ_WRITE_TOKEN` | Optional. Recap photo uploads. Get it from Vercel or `vercel env pull`. |

`BLOB_READ_WRITE_TOKEN` points at the shared Blob store. Local and preview uploads go under `dev/`, apart from production media. Without the token, the recap uploader is off, but existing photos still show.

You don't need the signup-email variables (`NEW_USER_WEBHOOK_SECRET`, `ADMIN_NOTIFY_EMAIL`, `SMTP_*`) or the "Scripts" section locally. The voice agent variables are covered in [Run the voice agents](#run-the-voice-agents-optional).

The publishable key is safe to share. Never commit the secret key.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| The sign-in link does nothing or logs you out | Open the app at `127.0.0.1:3001`, not `localhost:3001`. |
| No email arrives in Mailpit | The address must already be an account. Use a test user email, or create an account at `/signup`. |
| Test users are gone | Run `just db-reset`. |
| Schema errors after pulling | Run `just db-reset` to apply new migrations. |
