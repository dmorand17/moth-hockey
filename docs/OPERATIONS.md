# M.O.T.H Hockey: Operations

This runbook covers recurring tasks on the deployed environments (staging and prod). Read it when you need to reset staging data, load a season, or check on the voice agents.

For first-time deploy setup, see [`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md). For releases, see [`RELEASING.md`](./RELEASING.md).

## Reset staging data but keep users

This wipes the league data on staging and reloads the seed. Real accounts and their roles stay, so you can link players to them again afterward. Unlike `supabase db reset --linked`, it never touches `auth.users`, `user_profiles` or `user_roles`.

1. Make sure `.env.staging` has `SUPABASE_DB_URL` set to the staging **Session pooler** connection string (port 5432). The transaction pooler (port 6543) won't work, because the seed needs multi-statement transactions. Find it in the Supabase dashboard under Project Settings → Database → Connection string.
2. Load the file into your shell and run the script:

   ```bash
   set -a; source .env.staging; set +a
   ./scripts/reset-staging.sh
   ```

The script runs two SQL files. You can also run them yourself, or paste them into the dashboard SQL Editor:

```bash
psql "$SUPABASE_DB_URL" -f supabase/reset-staging.sql   # wipe league data, keep users
psql "$SUPABASE_DB_URL" -f supabase/seed.sql            # reload the seed
```

What happens:

| Kept | Wiped |
| --- | --- |
| `auth.users`, `auth.identities`, `user_profiles`, `user_roles`, `account_requests` | Seasons, teams, players, rosters, games, game events and appearances, stats, awards, captains, `content_pages` |

The wipe uses `TRUNCATE … CASCADE`, so it also empties every table that points at those: `game_availability`, `game_subs`, `game_write_ups`, `schedule_skips`, and **all** `posts`, including the site-wide message board.

After the reset:

- Players are recreated, so every player-to-user link is gone. Link them again on `/admin/players`.
- Captain assignments are gone. Assign them again. Users who were captains keep the `team_captain` role, because `TRUNCATE` skips the trigger that would remove it.
- `content_pages` is back to the seed content. Admin edits are lost.
- The seed also recreates the `@moth.test` test accounts.

Both SQL files are safe to rerun.

## Add one season to an existing database

Rerunning the full seed on a database that already has data fails on duplicate rows. To add one season, use a scoped loader that is safe to rerun. `supabase/seed-spring-2025.sql` is the example. It creates the players it needs and skips rows that already exist.

```bash
psql "$SUPABASE_DB_URL" -f supabase/seed-spring-2025.sql
```

## Keep Supabase from pausing

Supabase pauses idle projects. The `keep-supabase-warm` GitHub workflow (`.github/workflows/keep-supabase-warm.yml`) pings staging and prod every day at 12:00 UTC. If a ping fails, it sends an alert through ntfy saying the project may be paused. Restore the project from the Supabase dashboard.

You can also run the workflow by hand from the GitHub Actions tab.

## Deploy and check the voice agents

The voice scorekeeper and the Milkman run on LiveKit Cloud. They don't deploy with the app, so deploy them yourself after a release that changes them. Deploying disconnects active sessions, and each deploy recipe asks you to confirm.

| Task | Scorekeeper | Milkman |
| --- | --- | --- |
| Deploy to production | `just deploy-scorekeeper` | `just deploy-milkman` |
| Show status | `just status-scorekeeper` | `just status-milkman` |
| Tail logs | `just logs-scorekeeper` | `just logs-milkman` |
| Tail build logs | `just logs-scorekeeper --log-type build` | `just logs-milkman --log-type build` |

### Milkman staging deployment

The Milkman can also have a `staging` deployment on LiveKit Cloud. This needs the Ship plan or higher. To make the staging site use it, set `LIVEKIT_AGENT_DEPLOYMENT_TARGET=staging` on the Vercel staging / Preview environment. Leave it unset on Production.

```bash
just vercel-env LIVEKIT_AGENT_DEPLOYMENT_TARGET staging config
```

There is no CI workflow in the repo that deploys it. See [`MILKMAN.md`](./MILKMAN.md) for the one-time LiveKit setup. Redeploying staging disconnects active sessions right away, with no drain period.
