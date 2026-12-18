# Common commands. Run `just` to list them.

# The LiveKit Cloud account that owns the MOTH projects, passed to every `lk` command so the
# deploy works even when the CLI's default account is a different one. Override with MOTH_LK_USER.
lk_user := env("MOTH_LK_USER", "cMDaVMWy5gpyw5PwQQepjP")

default:
    @just --list

# Install dependencies
[working-directory: 'apps/web']
install:
    bun install

# Dev server on http://127.0.0.1:3001
[working-directory: 'apps/web']
dev:
    bun dev

# Dev server reachable from other devices on your Wi-Fi
[working-directory: 'apps/web']
dev-lan:
    bun run dev:lan

# Production build
[working-directory: 'apps/web']
build:
    bun run build

# Serve the production build
[working-directory: 'apps/web']
start:
    bun start

# ESLint
[working-directory: 'apps/web']
lint:
    bun run lint

# Unit tests over lib/
[working-directory: 'apps/web']
test:
    bun run test

# Lint + test
check: lint test

# Start the local Supabase stack (Postgres/Auth/Studio/Mailpit)
db-start:
    bunx supabase start

# Stop the local Supabase stack
db-stop:
    bunx supabase stop

# Print local Supabase URLs, ports, and keys
db-status:
    bunx supabase status

# Apply migrations and reseed the local database
db-reset:
    bunx supabase db reset

# Create a new migration file
db-migration name:
    bunx supabase migration new {{name}}

# Regenerate TypeScript types from the local schema
db-types:
    bunx supabase gen types typescript --local > apps/web/lib/supabase/database.types.ts

# Reseed the local current season (e.g. `just seed-sample 4`, `just seed-sample 5 --complete`)
seed-sample count="5" *args:
    apps/web/scripts/local/seed-sample.sh {{count}} {{args}}

# Push migrations to a cloud project (e.g. `just db-push staging --dry-run`)
db-push target *args:
    scripts/supabase-push.sh {{target}} {{args}}

# Add a Vercel env var to staging or prod; prompts for the value. type is secret (default,
# can't be read back) or config (readable later; use it for flags and URLs).
# e.g. `just vercel-env USAGE_INGEST_TOKEN staging`, `just vercel-env NEXT_PUBLIC_MILKMAN prod config --force`
[working-directory: 'apps/web']
vercel-env name target type="secret" *args:
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{type}}" in
        secret|config) ;;
        *) echo "type must be secret or config" >&2; exit 1 ;;
    esac
    case "{{target}}" in
        staging) vercel env add "{{name}}" --environment preview --git-branch staging --type "{{type}}" {{args}} ;;
        prod)    vercel env add "{{name}}" --environment production --type "{{type}}" {{args}} ;;
        *)       echo "target must be staging or prod" >&2; exit 1 ;;
    esac

# Install the voice agent's dependencies
[working-directory: 'apps/agents/scorekeeper']
install-scorekeeper:
    uv sync

# Run the voice agent locally, waiting for dispatches (needs apps/agents/scorekeeper/.env.local)
[working-directory: 'apps/agents/scorekeeper']
dev-scorekeeper:
    uv run python -m moth_agent.main dev

# Lint and test the voice agent
[working-directory: 'apps/agents/scorekeeper']
test-scorekeeper:
    uv run ruff check && uv run ruff format --check && uv run pytest

# Deploy the voice agent to LiveKit Cloud (production; disconnects active sessions)
[confirm('Deploy the voice agent to production?')]
[working-directory: 'apps/agents/scorekeeper']
deploy-scorekeeper:
    lk agent deploy --user {{lk_user}}

# Show the voice agent's status on LiveKit Cloud
[working-directory: 'apps/agents/scorekeeper']
status-scorekeeper:
    lk agent status --user {{lk_user}}

# Tail the voice agent's logs (e.g. `just logs-scorekeeper --log-type build`)
[working-directory: 'apps/agents/scorekeeper']
logs-scorekeeper *args:
    lk agent logs --user {{lk_user}} {{args}}

# Install the Milkman agent's dependencies
[working-directory: 'apps/agents/milkman']
install-milkman:
    uv sync

# Run the Milkman agent locally, waiting for dispatches (needs apps/agents/milkman/.env.local)
[working-directory: 'apps/agents/milkman']
dev-milkman:
    uv run python -m milkman.main dev

# Lint and test the Milkman agent
[working-directory: 'apps/agents/milkman']
test-milkman:
    uv run ruff check && uv run ruff format --check && uv run pytest

# Deploy the Milkman agent to LiveKit Cloud (production; disconnects active sessions)
[confirm('Deploy the Milkman agent to production?')]
[working-directory: 'apps/agents/milkman']
deploy-milkman:
    lk agent deploy --user {{lk_user}} --project moth-milkman

# Show the Milkman agent's status on LiveKit Cloud
[working-directory: 'apps/agents/milkman']
status-milkman:
    lk agent status --user {{lk_user}} --project moth-milkman

# Tail the Milkman agent's logs (e.g. `just logs-milkman --log-type build`)
[working-directory: 'apps/agents/milkman']
logs-milkman *args:
    lk agent logs --user {{lk_user}} --project moth-milkman {{args}}
