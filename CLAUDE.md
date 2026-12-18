# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Documentation

Project docs live in `docs/` — [`docs/README.md`](docs/README.md) is the index. Consult these before diving into code:

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — stack, directory layout, rendering/data-flow model, Supabase client split, auth & roles.
- [`docs/DATABASE.md`](docs/DATABASE.md) — schema, enums, RLS, helper functions, and triggers (built from the migrations).
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) — dev workflow, the Supabase migrations loop, and conventions.
- [`docs/LOCAL-TESTING.md`](docs/LOCAL-TESTING.md) — run locally and sign in as the seeded test users (magic link via Mailpit).
- [`PRODUCT.md`](PRODUCT.md) — who the app is for, its voice (locker-room wit, never in errors or scoring), and the product principles. Read it before design or copy work.
- [`docs/initial-build/`](docs/initial-build/) — build plans: `PLAN.md` (master source of truth), `MULTI-ROLE.md`, `MOBILE-PLAN.md`, `DEPLOY.md`.

### Keep docs current

Every change (feature, fix, migration, script, workflow) ends with a doc review before it's committed or the PR is opened: check `README.md` (features, commands, roadmap, screenshots in `docs/images/`), the `docs/` reference files (ARCHITECTURE, DATABASE, DEVELOPMENT, LOCAL-TESTING, OPERATIONS, RELEASING) and this file, and update whatever the change made stale in the same PR. New migrations always get a row in `docs/DATABASE.md`. If nothing needs updating, say so in the PR description.

## Critical: Next.js 16 + React 19

This project uses **Next.js 16.2.6** and **React 19.2.4**. Both have breaking changes vs. older versions you may have been trained on. Before writing any Next.js code, consult the local docs in `apps/web/node_modules/next/dist/docs/` rather than relying on memory — APIs, conventions, and file structure differ. Honor any deprecation notices you encounter there.

## Package Manager

The web app lives in `apps/web/` and uses **bun** (see `apps/web/bun.lock`); run bun commands from there. Use `bun install` / `bun add` rather than npm or yarn. Use `bunx` instead of `npx` for running local binaries (e.g. `bunx supabase`). `apps/web/package.json` declares `sharp` and `unrs-resolver` as `trustedDependencies` and lists them in `ignoreScripts` — preserve that arrangement when modifying dependencies.

## Commands

The `bun` commands run inside `apps/web/`; `just` recipes run from the repo root.

- `bun dev` — start the dev server (Next.js, runs on http://localhost:3001)
- `bun run build` — production build
- `bun start` — run the production build
- `bun run lint` — ESLint (flat config in `eslint.config.mjs`, extends `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`)
- `bun run test` — `bun test` over `lib/` (the pure, DB-free modules). UI and DB behavior are verified in the browser against the local stack.
- `just` — lists the `justfile` recipes, which wrap the above plus local Supabase commands (`db-start`, `db-reset`, `db-types`, `seed-sample`, `db-push`, …), Vercel env vars (`vercel-env`), the voice scorekeeper agent in `apps/agents/scorekeeper/` (`dev-scorekeeper`, `test-scorekeeper`, `deploy-scorekeeper`, `logs-scorekeeper`, …) and the Milkman agent in `apps/agents/milkman/` (`dev-milkman`, `test-milkman`, `deploy-milkman`, `logs-milkman`, …).

## Git Workflow

This repo uses a `feature → staging → main` branching model:

- **All feature branches and bug fixes must be created off `staging`**, not `main`.
- Feature PRs merge into `staging`.
- When ready to release, the `/staging-to-prod` skill creates a `staging → main` PR.
- After that PR merges, use the `/create-release` skill (`.claude/skills/create-release/scripts/create-release.sh`) to tag the release and create a GitHub release.

## Architecture

The repo has two kinds of app under `apps/`: `apps/web/` is the Next.js App Router project (`app/`), and `apps/agents/scorekeeper/` and `apps/agents/milkman/` are the Python voice agents. `supabase/` (migrations, seed) and `docs/` stay at the root. The web app is backed by Supabase (Postgres / Auth). Server-first: pages are React Server Components that read via `lib/queries.ts`; mutations live in colocated `actions.ts` server actions gated by `lib/auth.ts`. Tailwind v4 is configured in `app/globals.css`, not `tailwind.config.*`. TypeScript path alias `@/*` → `apps/web/`.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full directory layout, data-flow model, and Supabase client split, and [`docs/DATABASE.md`](docs/DATABASE.md) for the schema.
