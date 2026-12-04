# Common commands. Run `just` to list them.

default:
    @just --list

# Install dependencies
install:
    bun install

# Dev server on http://127.0.0.1:3001
dev:
    bun dev

# Dev server reachable from other devices on your Wi-Fi
dev-lan:
    bun run dev:lan

# Production build
build:
    bun run build

# Serve the production build
start:
    bun start

# ESLint
lint:
    bun run lint

# Unit tests over lib/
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
    bunx supabase gen types typescript --local > lib/supabase/database.types.ts

# Reseed the local current season (e.g. `just seed-sample 4`, `just seed-sample 5 --complete`)
seed-sample count="5" *args:
    scripts/local/seed-sample.sh {{count}} {{args}}

# Push migrations to a cloud project (e.g. `just db-push staging --dry-run`)
db-push target *args:
    scripts/supabase-push.sh {{target}} {{args}}

# Add a Vercel env var to staging or prod; prompts for the value (e.g. `just vercel-env USAGE_INGEST_TOKEN staging --force`)
vercel-env name target *args:
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{target}}" in
        staging) bunx vercel env add "{{name}}" --environment preview --git-branch staging {{args}} ;;
        prod)    bunx vercel env add "{{name}}" --environment production {{args}} ;;
        *)       echo "target must be staging or prod" >&2; exit 1 ;;
    esac

# Dev server with the voice scorekeeper on (needs the LiveKit vars in .env.local)
dev-voice:
    NEXT_PUBLIC_VOICE_SCOREKEEPER=1 bun dev

# Install the voice agent's dependencies
[working-directory: 'agent']
agent-install:
    uv sync

# Run the voice agent locally, waiting for dispatches (needs agent/.env.local)
[working-directory: 'agent']
agent-dev:
    uv run python -m moth_agent.main dev

# Lint and test the voice agent
[working-directory: 'agent']
agent-test:
    uv run ruff check && uv run ruff format --check && uv run pytest

# Deploy the voice agent to LiveKit Cloud (production; disconnects active sessions)
[confirm('Deploy the voice agent to production?')]
[working-directory: 'agent']
agent-deploy:
    lk agent deploy

# Show the voice agent's status on LiveKit Cloud
[working-directory: 'agent']
agent-status:
    lk agent status

# Tail the voice agent's logs (e.g. `just agent-logs --log-type build`)
[working-directory: 'agent']
agent-logs *args:
    lk agent logs {{args}}
