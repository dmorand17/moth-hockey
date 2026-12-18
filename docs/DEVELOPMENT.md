# Development

How to work in this repo day to day: commands, the database loop, and the conventions to follow. Read it before your first change.

Related docs:

- [`LOCAL-TESTING.md`](./LOCAL-TESTING.md): run the app locally and sign in as a test user.
- [`SUPABASE.md`](./SUPABASE.md): Supabase CLI reference and pushing migrations to the cloud.
- [`RELEASING.md`](./RELEASING.md): the branch model, staging → main, and release tags.
- [`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md): first-time Vercel and Supabase setup.

## Prerequisites

- [bun](https://bun.sh): package manager and runtime. Use `bun add` / `bun install`, never npm or yarn.
- [just](https://github.com/casey/just): runs the recipes in the [`justfile`](../justfile).
- Supabase CLI: the recipes run it with `bunx supabase`, which fetches it on demand. `brew install supabase/tap/supabase` also works.
- Docker, running. The local Supabase stack runs in containers.

## Set up a fresh clone

1. Install dependencies.

   ```bash
   just install
   ```

2. Start the local database.

   ```bash
   just db-start
   ```

3. Create your env file and fill in the "App" section. `just db-status` prints the local URL, publishable key and secret key.

   ```bash
   cp apps/web/.env.example apps/web/.env.local
   ```

4. Start the dev server at http://127.0.0.1:3001.

   ```bash
   just dev
   ```

To sign in, follow [`LOCAL-TESTING.md`](./LOCAL-TESTING.md).

## Everyday commands

Run `just` to list every recipe. Run them from the repo root: the web recipes run their `bun` commands inside `apps/web/`.

| Task | Command | Runs |
| --- | --- | --- |
| Dev server on :3001 | `just dev` | `bun dev` |
| Dev server reachable from your phone on Wi-Fi | `just dev-lan` | `apps/web/scripts/dev-lan.sh` |
| Lint and unit tests | `just check` | `bun run lint` + `bun run test` |
| Unit tests only | `just test` | `bun test lib` |
| Production build | `just build` | `bun run build` |
| Serve the production build | `just start` | `bun start` |
| Start / stop the local database | `just db-start` / `just db-stop` | `bunx supabase start` / `stop` |
| Print local URLs, ports and keys | `just db-status` | `bunx supabase status` |
| Reapply migrations and reseed | `just db-reset` | `bunx supabase db reset` |
| Regenerate DB types | `just db-types` | see [Regenerate the DB types](#regenerate-the-db-types) |
| Reseed the current season with sample data | `just seed-sample 4` | `apps/web/scripts/local/seed-sample.sh` |
| Push migrations to staging or prod | `just db-push staging` | `scripts/supabase-push.sh` |
| Add a Vercel env var | `just vercel-env NAME staging` | see [Add a Vercel env var](#add-a-vercel-env-var) |

Unit tests cover only the pure, database-free modules in `lib/`. Check UI and database behavior in the browser against the local stack.

The voice agents have their own recipes (`dev-scorekeeper`, `test-milkman`, and so on). See [`MILKMAN.md`](./MILKMAN.md) and `apps/agents/scorekeeper/README.md`.

`package.json` lists `sharp` and `unrs-resolver` under both `trustedDependencies` and `ignoreScripts`. Keep that arrangement when you change dependencies.

## Local database

The local stack runs Postgres, Auth, Studio and Mailpit.

| Service | Address |
| --- | --- |
| API | http://127.0.0.1:54321 |
| Postgres | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Studio (database UI) | http://127.0.0.1:54323 |
| Mailpit (catches outgoing email) | http://127.0.0.1:54324 |

### Reset the local database

```bash
just db-reset
```

This reruns every migration, then `supabase/seed.sql`. You lose any local data.

### Seed data

`supabase/seed.sql` runs on every reset. It creates a season, teams, players, games, and three dev users: `admin@moth.test`, `scorekeeper@moth.test` and `player@moth.test`. See [`LOCAL-TESTING.md`](./LOCAL-TESTING.md) for details.

To replace the current season with a generated one:

```bash
just seed-sample 4             # 4 teams, no byes
just seed-sample 5             # 5 teams, with byes
just seed-sample 5 --complete  # every week and the playoffs already played
```

## Add a migration

Migrations live in `supabase/migrations/` as `NNNN_name.sql`. They run in number order.

1. Create the next-numbered file by hand, for example `supabase/migrations/0037_add_something.sql`. (`just db-migration add_something` also works, but it makes a timestamped file; rename it to the next number.)
2. Write plain SQL.
3. Apply it locally.

   ```bash
   just db-reset
   ```

4. Regenerate the types and commit them with the migration.

   ```bash
   just db-types
   ```

5. Add a row for the migration to [`DATABASE.md`](./DATABASE.md), and update its table, RLS and function sections.
6. Right after the code that needs it merges, push the migration to the cloud project. See [`SUPABASE.md`](./SUPABASE.md#pushing-migrations-to-a-cloud-project).

If you changed the schema in Studio instead, capture it as a migration file:

```bash
bunx supabase db diff -f my_change
```

**Enum gotcha.** Postgres won't let you use a new enum value in the same transaction that adds it. Put `alter type … add value` in its own migration, before any migration that uses the value (see `0003_user_role_enum.sql`). Creating a brand-new enum type and using it in the same migration is fine (see `0009`).

## Regenerate the DB types

`apps/web/lib/supabase/database.types.ts` is generated from the local schema. Regenerate it after every schema change:

```bash
just db-types
```

The raw command is `bunx supabase gen types typescript --local > apps/web/lib/supabase/database.types.ts` (from the repo root). Don't add `2>&1`: a stderr line ("Connecting to db…") would land in the file and break the types.

## Add a Vercel env var

`NEXT_PUBLIC_*` vars are baked in at build time. Each branch builds with its own Supabase URL and publishable key, set per environment in Vercel.

First, install the [Vercel CLI](https://vercel.com/docs/cli) and run `vercel link` once. Then:

```bash
just vercel-env NAME staging          # Preview environment, staging branch only
just vercel-env NAME prod             # Production
just vercel-env NEXT_PUBLIC_MILKMAN prod config
just vercel-env NAME prod secret --force
```

It prompts for the value. The third argument is the type:

| Type | Use for |
| --- | --- |
| `secret` (default) | Keys and tokens. The value can't be read back later. |
| `config` | Flags and URLs. The value stays readable. |

Add `--force` after the type to replace an existing value. A new value reaches a deployment on its next build. The full list of vars is in `.env.example`.

## Branches and deploys

Cut every branch off `staging`, not `main`. Feature PRs merge into `staging`; `staging` is promoted to `main` for a release. See [`RELEASING.md`](./RELEASING.md).

## Make the first admin

Every signup gets `role = 'player'` from the `on_auth_user_created` trigger. Promote the first admin by hand: locally with `psql`, in the cloud with the Supabase SQL editor.

```sql
update public.user_roles
set role = 'admin'
where user_id = (select id from auth.users where email = 'you@example.com');
```

After that, change roles on `/admin/users`. Locally, `admin@moth.test` is already an admin.

## Conventions

- **Next.js 16 and React 19.** Their APIs differ from older versions. Check `node_modules/next/dist/docs/` before writing framework code. Middleware is `proxy.ts`, not `middleware.ts`. Put page-level `themeColor` in the `viewport` export, not `metadata`.
- **Server first.** Pages are Server Components that read through `lib/queries.ts`. Writes go through a colocated `actions.ts` (`"use server"`) that calls `requireRole(...)` first. See [`ARCHITECTURE.md`](./ARCHITECTURE.md).
- **Tailwind v4.** It is configured in `app/globals.css`. There is no `tailwind.config.*`.
- **RLS backs every write.** Row-level security (RLS) checks the user's role in the database, even if a route forgets to. See [`DATABASE.md`](./DATABASE.md).
- **Mobile first.** Design at 360–390px wide, with tap targets of at least 44px and no horizontal scroll. Rules are in [`initial-build/PLAN.md`](./initial-build/PLAN.md); the punch list is in [`initial-build/MOBILE-PLAN.md`](./initial-build/MOBILE-PLAN.md).

## Feature notes

### Box scores and availability (#122)

- **Box score.** Live and final games show a box score built from the scorekeeper's check-in (`game_appearances`) and the game's events. The logic is in `lib/box-score.ts`. Skaters show G, A, PTS, PEN, PS, PSG. Goalies show GA, PSF, PSV and the result.
- **Starting a game locks in availability.** `startGame` and `updateRoster` call `lib/lineup-availability.ts`. Every rostered player becomes `in` if checked in and `out` if not, overriding what they reported. Subs get no availability row. Failures log as `[lineup-availability]` and never block a start or a lineup edit. Games played before this shipped were not backfilled.
- **Availability is locked after puck drop.** `setAvailability` (player, `app/account/actions.ts`) and `setPlayerAvailability` (captain, `app/games/[id]/actions.ts`) reject changes once the game is not `scheduled`. Admins can still correct availability on started or final games through `setPlayerAvailability`; the game page keeps the IN/OUT toggles for admins after a game is final (#185). Subs can only change while the game is scheduled.
- **Per-game positions** (`0025`). `game_appearances.position` stores the position a player plays in that game. `startGame` and `updateRoster` write it from the check-in. `resolvePosition` in `lib/box-score.ts` picks the display position in this order: appearance, then `game_subs`, then `team_players`, then `"forward"`. Games before `0025` have `null` and fall through the chain.
- **Game page tabs.** Preview/Recap, Box score (with availability once started) and Play-by-play are tabs in `components/GameTabs.tsx`. The URL hash holds the active tab.

### AI write-ups (#19)

A model writes game previews, game recaps and the season recap report through OpenRouter. The client is `lib/write-ups/openrouter.ts`.

**When they run**

- A Vercel cron job (`vercel.json`, daily at 18:00 UTC) calls `/api/cron/write-ups`. It writes previews for games in the next 36 hours and missing recaps from the last 7 days.
- Finalizing a game also writes its recap in the background.
- Admins see "Generate preview" (scheduled game) or "Generate recap" (final game) on a game with no write-up. Use it for finals outside the 7-day window. It never replaces an existing write-up.
- "Regenerate" (admin) writes the new text first. It replaces the current write-up only if that succeeds.

To run the cron locally:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3001/api/cron/write-ups
```

**Env vars** (see `.env.example`)

| Variable | Purpose |
| --- | --- |
| `OPENROUTER_API_KEY` | OpenRouter key |
| `WRITE_UP_MODEL` | Primary model. Default `deepseek/deepseek-v4.1-flash-1017`. |
| `WRITE_UP_FALLBACK_MODEL` | Used when the primary fails. Default `openai/gpt-6-luna`. |
| `RECAP_SUMMARY_MODEL` / `RECAP_SUMMARY_FALLBACK_MODEL` | Season recap report only, for example `anthropic/claude-sonnet-5.5`. It runs once a season, so a stronger model costs cents. Empty means use the `WRITE_UP_*` models. |
| `SUPABASE_SECRET_KEY` | Server-only service-role key; the cron writes with it. |
| `CRON_SECRET` | Bearer token Vercel sends to the cron route. |

Change a model in Vercel's env settings; it takes effect on the next build.

**OpenRouter setup.** The workspace must allow the DeepSeek and OpenAI providers, plus the provider of any model you set in Vercel. With Zero Data Retention on, keep at least one ZDR-compliant endpoint allowed per model.

**Reasoning cap.** Every call sends `reasoning: { max_tokens: max_tokens / 4 }` and `provider: { require_parameters: true }`. Reasoning tokens count against `max_tokens` and the timeout. Once, a provider ignored the cap, spent the whole 6,000-token budget reasoning (`finish_reason=length`, no text), and forced the fallback. `require_parameters` keeps OpenRouter on providers that honor the cap. If none do, the call fails fast and the fallback runs.

**What's stored.** Inputs include each team's standings place, its top 3 season points leaders with league ranks, the expected goalie's season record, this season's head-to-head, and (for recaps) every scorer's season totals after the game. Each write-up saves the exact model input in `input`; admins can open "View AI input" on the card.

**Logs.** Each event is one JSON line in Vercel → Logs. Search by event name or any value. Prompts and outputs are never logged, only their sizes.

| Event | When | Fields |
| --- | --- | --- |
| `ai.call` | Every OpenRouter call | `feature` (`write-up` with `kind`/`game`, or `season-summary` with `season`), `role` (primary/fallback), `requested` and the answering `model`, `provider`, generation `id` (look it up on OpenRouter's activity page), `ms`, `finish`, `promptTokens`/`completionTokens`/`reasoningTokens`, `costUsd`, `promptChars`/`outputChars`, `maxTokens`/`reasoningBudget`/`timeoutMs`. On failure: `ok:false`, `error` and HTTP `status`, at warning level. |
| `ai.fallback` | The primary failed and the fallback runs | `from`, `to`, `reason` |
| `ai.write-up` | A write-up finished | `gameId`, `kind`, `status` (created/exists/not_ready/failed), `detail` |
| `ai.summary` | A season report finished | `season`, `outcome` (saved/rejected/error), `model`, `words`, `sections`, `unknownNumbers`, or `reason`/`error` |
