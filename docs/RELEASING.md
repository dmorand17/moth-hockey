# Releasing M.O.T.H Hockey

This guide covers how a change gets from a branch to production: branching, migrations, shipping staging to prod, and tagging a release. Read it before you open a PR or cut a release.

For the first-time Vercel and Supabase setup, see [`initial-build/DEPLOY.md`](./initial-build/DEPLOY.md).

## How branches map to environments

```text
feature or fix branch  →  staging  →  main
```

| Branch | Vercel environment | Supabase project |
| --- | --- | --- |
| `staging` | Preview (staging) | staging (`ecvktaljsvrecozmfayj`) |
| `main` | Production | prod (`fpvqzzkauhifixnzppwh`) |

Rules:

- Branch off `staging`, never `main`.
- Feature and fix PRs target `staging`. Merging deploys staging.
- `main` only changes through the "Staging to Prod" PR. Don't commit to `main` directly.
- Vercel deploys code, but it doesn't run database migrations. You push those yourself.
- The Vercel project builds from `apps/web` (Settings → Build and Deployment → Root Directory).

## Ship a feature or fix

1. Start from the latest `staging`:

   ```bash
   git checkout staging && git pull origin staging
   ```

2. Create a branch:

   ```bash
   git checkout -b feat/my-thing   # or fix/my-bug
   ```

3. Commit and push:

   ```bash
   git add <files>
   git commit -m "feat(scope): what and why"
   git push -u origin feat/my-thing
   ```

4. Open a PR into `staging`:

   ```bash
   gh pr create --base staging --title "feat(scope): ..." --body "..."
   ```

5. Merge when approved. Staging deploys on its own.
6. If the branch adds a migration, push it to staging right after the merge. See [Push a migration](#push-a-migration).

## Push a migration

Migrations live in `supabase/migrations/` as `NNNN_name.sql`. Test yours locally first with `just db-reset`.

Push a migration right after you merge the PR that adds it. Until it's applied, new code that reads the missing table or column fails, so don't leave a gap.

`just db-push` wraps `scripts/supabase-push.sh`. It reads credentials from `.env.staging` or `.env.production` (copy `.env.example` and fill in the "Scripts" section).

```bash
just db-push staging --dry-run   # list what will apply
just db-push staging             # apply it
```

```bash
just db-push prod --dry-run
just db-push prod                # asks you to confirm
```

See [`SUPABASE.md`](./SUPABASE.md) for the token permissions and how to fix migration history errors.

## Ship staging to prod

1. Open the "Staging to Prod" PR. In Claude Code, run the `/staging-to-prod` skill. Or run the script:

   ```bash
   .claude/skills/staging-to-prod/scripts/create-pr.sh
   ```

   It creates a PR from `staging` to `main` titled `Staging to Prod`. The body lists the feature PRs, any new migrations, and a checklist. If nothing is waiting or a PR is already open, it says so and stops.

2. Review and merge the PR on GitHub. Merging is your call. Claude doesn't merge it.
3. If the PR lists migrations, push them to prod right after the merge:

   ```bash
   just db-push prod --dry-run
   just db-push prod
   ```

   Check the Supabase dashboard to confirm they applied. CI also flags new migrations on PRs into `main`.

4. Confirm the Vercel production deploy succeeded, in the Vercel dashboard or the GitHub status check.
5. Spot-check the changed areas in prod.
6. If the release changed the voice agents, deploy them. They don't deploy with the app:

   ```bash
   just deploy-scorekeeper
   just deploy-milkman
   ```

7. [Tag the release](#tag-a-release).

## Tag a release

Run this after the "Staging to Prod" PR is merged.

1. In Claude Code, run the `/create-release` skill. Or run the script:

   ```bash
   .claude/skills/create-release/scripts/create-release.sh
   ```

2. Pick the release type when it asks:

   | Choice | When | Example |
   | --- | --- | --- |
   | Patch | Bug fixes, small tweaks | `v3.11.0` → `v3.11.1` |
   | Minor | New features, nothing breaks | `v3.11.0` → `v3.12.0` |
   | Major | Big new features or breaking changes | `v3.11.0` → `v4.0.0` |
   | Custom | You type the version | |

   To skip the question, pass the version:

   ```bash
   .claude/skills/create-release/scripts/create-release.sh v3.12.0
   ```

3. The script tags `main`, pushes the tag, and creates a GitHub release. The title is just the tag, such as `v3.11.0`. It stops if `staging` isn't merged into `main` yet, or if the tag already exists.
4. Replace the generated notes with descriptive ones. The script only lists PR titles. Good notes say what changed for users, grouped by area, and end with the PR numbers. See `v3.11.0` for an example.

   ```bash
   gh release edit v3.12.0 --notes-file notes.md
   ```

Versions follow semver: `vMAJOR.MINOR.PATCH`.

## Quick reference

| Task | Command |
| --- | --- |
| Start a branch | `git checkout staging && git pull && git checkout -b feat/name` |
| Push migrations to staging | `just db-push staging` |
| Open the Staging to Prod PR | `/staging-to-prod` or `.claude/skills/staging-to-prod/scripts/create-pr.sh` |
| Push migrations to prod | `just db-push prod` |
| Deploy the voice agents | `just deploy-scorekeeper`, `just deploy-milkman` |
| Tag and publish a release | `/create-release` or `.claude/skills/create-release/scripts/create-release.sh` |
