# Supabase

Command reference for the Supabase side of the app: the local stack, migrations, and the staging and production projects. Read it before you push a migration or run anything against a cloud database.

The recipes run the CLI with `bunx supabase …`; `brew install supabase/tap/supabase` also works. The day-to-day migration loop is in [`DEVELOPMENT.md`](./DEVELOPMENT.md#add-a-migration). Signing in locally is in [`LOCAL-TESTING.md`](./LOCAL-TESTING.md). First-time setup is in [`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md).

## Projects

| Environment | Git branch | Supabase project | Ref |
| --- | --- | --- | --- |
| Production | `main` | `moth-hockey-prod` | `fpvqzzkauhifixnzppwh` |
| Staging | `staging` | staging project | `ecvktaljsvrecozmfayj` |

You can also read a ref from the dashboard URL: `app.supabase.com/project/<ref>`.

## Local stack

| Task | Command |
| --- | --- |
| Start Postgres, Auth, Studio and Mailpit (Docker) | `just db-start` |
| Print URLs, ports and keys | `just db-status` |
| Stop, keeping the data | `just db-stop` |
| Stop and wipe the local data volume | `bunx supabase stop --no-backup` |
| Reapply every migration, then `seed.sql` | `just db-reset` |
| Regenerate `lib/supabase/database.types.ts` | `just db-types` |

Local addresses: app http://127.0.0.1:3001, API `:54321`, Postgres `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, Studio `:54323`, Mailpit `:54324`.

## Migration commands

Migrations live in `supabase/migrations/` as `NNNN_name.sql` and run in order. See [`DEVELOPMENT.md`](./DEVELOPMENT.md#add-a-migration) for the full steps and the enum gotcha.

| Task | Command |
| --- | --- |
| Create a migration (timestamped; rename to the next `NNNN`) | `just db-migration add_something` |
| Turn schema changes made in Studio into a migration | `bunx supabase db diff -f my_change` |
| Compare local and remote applied migrations (needs a linked project) | `bunx supabase migration list --remote` |

## Pushing migrations to a cloud project

Use `just db-push` (it runs `scripts/supabase-push.sh`). Each run links the target project's built-in ref, checks the link worked, then runs `db push --remote`. That applies, in order, every local migration the project hasn't recorded yet. Because it links every time, a push can't land on whichever project you linked last.

1. Copy `.env.example` to `.env.staging` or `.env.production` and fill in its "Scripts" section:

   | Variable | Purpose |
   | --- | --- |
   | `SUPABASE_ENV` | `staging` or `production`. The script refuses to run if it doesn't match the target. |
   | `SUPABASE_PROJECT_REF` | Optional. Overrides the built-in ref. |
   | `SUPABASE_ACCESS_TOKEN` | Supabase personal access token (permissions below). |
   | `SUPABASE_DB_PASSWORD` | The project's database password. |

2. See what would run.

   ```bash
   just db-push staging --dry-run
   ```

3. Apply it.

   ```bash
   just db-push staging
   just db-push prod          # asks you to confirm; --yes skips that in CI
   ```

If `SUPABASE_ACCESS_TOKEN` or `SUPABASE_DB_PASSWORD` isn't exported, the script loads `.env.staging` or `.env.production` itself. It loads them inside the script only, so the secrets don't stay in your shell. CI can export the variables instead.

**Token permissions.** The access token needs **Read** on Project Settings, API Keys, API Key Secrets and **Database Pooling Config**. Without the pooling permission, `link` can't set up the IPv4 pooler. The CLI then tries IPv6 and fails with `DbConfigIpv6Error` on most home networks. CLI v3 targets the local stack unless you pass `--remote`; the script passes it for you.

**Never run `supabase/seed.sql` against a cloud database.** It holds local test fixtures, and its header grants privileges only the local stack needs. Cloud projects already have the right default privileges.

## When to migrate

Vercel deploys by branch. The `staging` branch builds a Preview against the staging project. `main` builds Production against the prod project. Merging deploys, so **migrate the target project before you merge**. New code that queries a missing table or column will error.

Migrations here are additive and backward compatible, so applying them before the deploy is safe. CI (`.github/workflows/ci.yml`) adds a warning to `main` PRs that add migrations, as a reminder.

## Link a cloud project by hand

Only needed for remote commands other than a push, such as `db reset` or `migration repair`.

```bash
bunx supabase projects list                   # the linked project is marked
bunx supabase link --project-ref <ref>        # use a ref from the Projects table
```

The link is per machine and lives in `supabase/.temp/`. Check which project is linked before any remote command. It's easy to be linked to prod when you meant staging.

## Fix "type … already exists" (drifted migration history)

`db push` sometimes tries to rerun an old migration and fails, for example with `type "playoff_round" already exists`. That means the project's `supabase_migrations` table is behind its real schema.

1. In the Studio SQL editor, confirm every object the migration creates is fully present.
2. Mark the migration applied without running it, then push the rest.

   ```bash
   bunx supabase migration repair --status applied <version>   # e.g. 0007
   just db-push staging
   ```

If the migration is only partly applied, don't repair it. Finish it or drop the leftover objects first. When in doubt, inspect before you repair.

## Connect to a cloud database (psql, one-off seeds)

Dashboard → Project Settings → Database → Connection string → **Session pooler** (port 5432). Don't use the transaction pooler on 6543: multi-statement SQL needs the session pooler. Don't use the deprecated direct `db.<ref>.supabase.co` host.

Cloud RLS is live. Public tables are readable by anyone; writes need a signed-in user with the right role. See [`DATABASE.md`](./DATABASE.md).
