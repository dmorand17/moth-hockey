# M.O.T.H Hockey — Docs

Web app paths in these docs (`app/…`, `lib/…`, `components/…`, `public/…`) are relative to `apps/web/`. Paths outside the web app (`apps/agents/…`, `supabase/…`, `scripts/…`) are from the repo root.

## Reference (current state)

- [PRODUCT.md](../PRODUCT.md) — product truth: users, purpose, voice, binding constraints and principles. Read by `/impeccable` design work.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — stack, directory layout, rendering/data flow, Supabase client split, auth & roles.
- [DATABASE.md](./DATABASE.md) — schema from the migrations: enums, tables, RLS, helper functions, triggers.
- [DEVELOPMENT.md](./DEVELOPMENT.md) — dev workflow: bun commands, the Supabase migrations loop, conventions.
- [SUPABASE.md](./SUPABASE.md) — Supabase command reference: local stack, migrations, linking to projects, pushing to cloud.
- [LOCAL-TESTING.md](./LOCAL-TESTING.md) — run locally and sign in as the seeded test users (magic link via Mailpit).
- [RELEASING.md](./RELEASING.md) — release process: branch model, feature → staging → main flow, migration pushes, release tagging.
- [MILKMAN.md](./MILKMAN.md) — the Milkman voice assistant (signed-in, read-only): flow, tools, cost controls, env vars, deploy.
- [VOICE-SCOREKEEPER.md](./VOICE-SCOREKEEPER.md) — score a live game by voice: what to say, how to turn it on, how the app side works.
- [MCP.md](./MCP.md) — the scorekeeping MCP server: tools, setup, connecting Claude Code, Cursor or Claude Desktop.
- [MILKMAN-VOICES.md](./MILKMAN-VOICES.md) — TTS voices to try for the Milkman, with model and voice IDs.
- [DESIGN.md](../DESIGN.md) — visual system ("The Rink Scoreboard"): colors, type, shapes, components and do's/don'ts, with a machine-readable sidecar in `.impeccable/design.json`.
- [OPERATIONS.md](./OPERATIONS.md) — recurring ops runbook: reset staging data (keep users), keep Supabase awake, deploy and check the voice agents.
- [COSTS.md](./COSTS.md) — `/admin/costs` AI/LiveKit cost tracker: ingest API, agent wiring, pricing sources.
- [EMAIL.md](./EMAIL.md) — auth email/SMTP: fixing "email rate limit exceeded" in prod via a custom SMTP provider.

## Decisions (`adr/`)

- [adr/](./adr/README.md) — Architecture Decision Records. Start with [0001 — Game Preview / Matchup Analyzer](./adr/0001-game-preview-matchup-analyzer.md).

## Build plans (`initial-build/`)

- [PLAN.md](./initial-build/PLAN.md) — master build plan: scope, data model, routes, roles/permissions, Phase 1/2 checklists. Living source of truth.
- [MULTI-ROLE.md](./initial-build/MULTI-ROLE.md) — design + migration plan for many-to-many user roles. Not yet implemented.
- [MOBILE-PLAN.md](./initial-build/MOBILE-PLAN.md) — mobile-first punch list. Complete.
- [DEPLOY.md](./initial-build/DEPLOY.md) — deploy to Vercel + Supabase cloud.
