# Development

Day-to-day workflow for working in this repo. For *running and signing in*
locally, see [`LOCAL-TESTING.md`](./LOCAL-TESTING.md); for the release process
(branch model, staging → main, tagging), see [`RELEASING.md`](./RELEASING.md);
for the initial Vercel + Supabase setup, see
[`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md).

## Prerequisites

- [bun](https://bun.sh) — package manager + runtime
- Supabase CLI — commands below use `bunx supabase` (fetches the CLI on demand);
  `brew install supabase/tap/supabase` also works
- Docker running (the local Supabase stack runs in containers)

## App commands

```bash
bun install
bun dev          # Next.js dev server → http://127.0.0.1:3001
bun run build    # production build
bun start        # serve the production build
bun run lint     # ESLint (flat config, eslint.config.mjs)
bun run test     # bun test over lib/ (pure modules)
bun run dev:lan  # dev server reachable from other devices on your Wi-Fi (scripts/dev-lan.sh)
```

The [`justfile`](../justfile) wraps these and the Supabase commands below
(`just dev`, `just check`, `just db-reset`, `just seed-sample 4`, …) — run `just` to list them.

`package.json` lists `sharp` and `unrs-resolver` under `trustedDependencies` /
`ignoreScripts` — preserve that when changing dependencies. Use `bun add` /
`bun install`, not npm/yarn.

## Local Supabase

```bash
bunx supabase start   # boot Postgres/Auth/Studio/Mailpit (first run pulls images)
bunx supabase status  # print URLs, ports, and keys
bunx supabase stop    # shut the stack down
```

Studio (DB UI) is at `:54323`, Mailpit (catches outgoing email) at `:54324`.
Connection string for `psql`: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

## Migrations workflow

Migrations live in `supabase/migrations/` as `NNNN_name.sql`, applied in order.

**Create a migration** — add the next-numbered file, write plain SQL:

```bash
# either let the CLI scaffold a timestamped file:
bunx supabase migration new add_something
# or follow the existing 000N_name.sql convention by hand
```

**Apply locally** — the simplest loop is a full reset (re-runs every migration,
then `seed.sql`):

```bash
bunx supabase db reset
```

**Capture changes made in Studio** into a migration file:

```bash
bunx supabase db diff -f my_change
```

**Push to a linked cloud project:** `bunx supabase db push` (see DEPLOY.md).

> **Enum gotcha:** Postgres rejects using a new enum value in the same
> transaction that adds it. Put `alter type … add value` in its own migration
> *before* any migration that references the new value — see
> `0003_user_role_enum.sql`.

## Branches & deploys

This repo uses a `feature → staging → main` model. Always cut branches off
`staging`, not `main`. See [`RELEASING.md`](./RELEASING.md) for the full
workflow: feature PRs, the staging → main promotion, migration pushes, and
release tagging.

`NEXT_PUBLIC_*` vars are baked in at build time, so each branch builds with its
own Supabase URL + publishable key scoped in Vercel. To add a var, run
`just vercel-env NAME staging` (Preview, `staging` branch only) or
`just vercel-env NAME prod` (Production). It prompts for the value and needs the
[Vercel CLI](https://vercel.com/docs/cli) (`vercel`) installed and the repo linked once
with `vercel link`. The third argument is the type: `secret` (the default; the value
can't be read back later) or `config` (readable later, for flags and URLs), e.g.
`just vercel-env NEXT_PUBLIC_MILKMAN prod config`. Add `--force` after the type to
replace an existing value: `just vercel-env NAME prod secret --force`. A new value reaches a deployment on its next build. For the initial provisioning
runbook (Supabase projects, Vercel env vars, auth/SMTP, custom domain), see
[`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md).

## Seed data

`supabase/seed.sql` runs automatically after `bunx supabase db reset`. It seeds a
season/teams/players/games plus three deterministic dev users
(`admin@moth.test`, `scorekeeper@moth.test`, `player@moth.test`) — details in
[`LOCAL-TESTING.md`](./LOCAL-TESTING.md).

## Generated types

`lib/supabase/database.types.ts` is generated. Regenerate after schema changes:

```bash
bunx supabase gen types typescript --local > lib/supabase/database.types.ts
```

## Conventions

- **Next.js 16 / React 19** — APIs differ from older versions. Consult
  `node_modules/next/dist/docs/` before writing framework code. Middleware is
  `proxy.ts` (not `middleware.ts`); page-level `themeColor` goes in the
  `viewport` export, not `metadata`.
- **Server-first** — pages are Server Components. Read via `lib/queries.ts`;
  mutate via colocated `actions.ts` (`"use server"`) that call `requireRole(...)`
  before writing. See [`ARCHITECTURE.md`](./ARCHITECTURE.md).
- **Tailwind v4** — configured in `app/globals.css`; there is no
  `tailwind.config.*`.
- **RLS-aware** — every write needs an authenticated user with the right role;
  the database enforces it even if a route guard is missed. See
  [`DATABASE.md`](./DATABASE.md).
- **Mobile-first** — design at 360–390px, tap targets ≥44px, no horizontal
  scroll. Full rules in [`initial-build/PLAN.md`](./initial-build/PLAN.md) and the
  punch list in [`initial-build/MOBILE-PLAN.md`](./initial-build/MOBILE-PLAN.md).

## Bootstrapping the first admin

Every signup gets `role = 'player'` via the `on_auth_user_created` trigger, so the
first admin is promoted by hand (locally via `psql`, in cloud via the SQL editor):

```sql
update public.user_roles
set role = 'admin'
where user_id = (select id from auth.users where email = 'you@example.com');
```

After that, role changes flow through `/admin/users`. (Locally, `admin@moth.test`
is already seeded as admin.)

## Box scores and locked availability (#122)

- Live and final games show a **box score** built from the scorekeeper's check-in (`game_appearances`) and the game's events (`lib/box-score.ts`, tested). Skaters: G · A · PTS · PEN · PS · PSG; goalies: GA · PSF · PSV · result.
- **Starting a game locks in availability:** every rostered player becomes `in` if checked in and `out` if not, overriding earlier self-reports (`lib/lineup-availability.ts`, called from `startGame` and `updateRoster`). Subs get no availability row. Failures are logged as `[lineup-availability]` and never block a start or a lineup edit. Games played before this shipped were not backfilled.
- **Availability is locked after puck drop:** `setAvailability` (player self-service) and `setPlayerAvailability` (captain) reject changes once the game is no longer `scheduled`. Admins may still correct availability on started or final games via `setPlayerAvailability`; the game page keeps the IN/OUT toggles for admins after finalize (#185). Subs stay scheduled-only.
- **Per-game positions** (`0025`): `game_appearances.position` stores the position a player actually plays in that game. `startGame` and `updateRoster` write it from the check-in roster; `resolvePosition` (`lib/box-score.ts`) resolves the final display position (appearance → `game_subs` → `team_players` → `"forward"`). Older games (pre-`0025`) have `null` and fall back through the chain.
- The game page splits Preview/Recap, Box score (with availability once started) and Play-by-play into tabs (`components/GameTabs.tsx`; the active tab lives in the URL hash).

## AI write-ups (#19)

Game previews and recaps, and the season recap report, are written by a model through OpenRouter.

- **Model:** `WRITE_UP_MODEL` (default `deepseek/deepseek-v4.1-flash-1017`), falling back to
  `WRITE_UP_FALLBACK_MODEL` (default `openai/gpt-6-luna`). Change either in
  Vercel's env settings; no deploy needed.
- **Season report model:** `RECAP_SUMMARY_MODEL` / `RECAP_SUMMARY_FALLBACK_MODEL`
  override the models for the season recap report only (it's generated once a
  season, so a stronger model such as `anthropic/claude-sonnet-5.5` costs cents).
  Unset or empty falls back to the `WRITE_UP_*` models. The `ai.call` log's
  `feature: "season-summary"` lines show which model answered.
- **Reasoning:** every call sends `reasoning: { max_tokens: max_tokens / 4 }` and
  `provider: { require_parameters: true }`. Reasoning tokens count against `max_tokens`
  and the timeout; a provider that ignored the cap once spent the whole 6,000-token
  budget reasoning (`finish_reason=length`, no text) and forced the fallback.
  `require_parameters` keeps OpenRouter on providers that honour the cap; if none do,
  the call fails fast and the fallback runs.
- **Logs (Vercel → Logs; search an event name or any value):** one JSON line per event.
  - `ai.call` — every OpenRouter call: `feature` (`write-up` with `kind`/`game`, or
    `season-summary` with `season`), `role` (primary/fallback), `requested` vs. the
    `model` that answered, `provider`, OpenRouter generation `id` (look it up in the
    OpenRouter activity page), `ms`, `finish` reason, `promptTokens`/`completionTokens`/
    `reasoningTokens`, `costUsd`, `promptChars`/`outputChars`, `maxTokens`/`reasoningBudget`/`timeoutMs`;
    on failure `ok:false` with the `error` and HTTP `status` (warning level).
  - `ai.fallback` — the primary failed and the fallback is being tried (`from`, `to`, `reason`).
  - `ai.write-up` — a write-up's outcome: `gameId`, `kind`, `status`
    (created/exists/not_ready/failed), `detail`.
  - `ai.summary` — a season report's outcome: `season`, `outcome`
    (saved/rejected/error), `model`, `words`, `sections`, `unknownNumbers`, or the `reason`/`error`.

  Prompts and outputs are never logged, only their sizes.
- **When:** a Vercel Cron job (`vercel.json`, daily 18:00 UTC) calls
  `/api/cron/write-ups` for previews of games in the next 36h and recaps missing
  from the last 7 days. Finalizing a game also writes its recap in the background.
- **Run it locally:**
  `curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3001/api/cron/write-ups`
- **Env:** `OPENROUTER_API_KEY`, `SUPABASE_SECRET_KEY` (server-only), `CRON_SECRET`,
  plus the two model vars. See `.env.example`.
- **OpenRouter guardrails:** the workspace must allow the DeepSeek and OpenAI
  providers (plus any provider of a model set in Vercel). With Zero Data Retention on, at least one ZDR-compliant endpoint per
  model must stay allowed.
- **Tests:** `bun run test` runs the pure-module tests in `lib/`.
- **Generate (admin):** a game with no write-up shows admins a "Generate preview" (scheduled) or "Generate recap" (final) button — useful for finals outside the cron's 7-day window. It never replaces an existing write-up.
- **Regenerate (admin):** generates the new text first and only replaces the current
  write-up if that succeeds; on failure the current write-up is kept.
- **Season context:** Inputs include each team's standings place, top-3 season points leaders with league ranks, the expected goalie's season record, head-to-head this season, and (recaps) every scorer's season totals after the game.
- **AI input stored:** each write-up stores the exact model input (`input`); admins
  can open "View AI input" on the card to inspect it.
- **Generation log line format:** see **Logs** above (`ai.write-up`, plus one `ai.call` per model call).
