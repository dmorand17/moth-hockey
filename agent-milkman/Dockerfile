# syntax=docker/dockerfile:1
# Based on the LiveKit Cloud Python (uv) template:
# https://docs.livekit.io/deploy/agents/builds/
ARG PYTHON_VERSION=3.13
FROM ghcr.io/astral-sh/uv:python${PYTHON_VERSION}-bookworm-slim AS base
ENV PYTHONUNBUFFERED=1
# Compile to bytecode at install, so the first import is fast (agent cold start).
ENV UV_COMPILE_BYTECODE=1
# The LiveKit native core reads the system trust store; slim images lack it.
RUN apt-get update -qq && apt-get install --no-install-recommends -y ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS build
WORKDIR /app
# Dependencies first, so code-only changes reuse this layer.
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
# Plugin files, cached across code-only changes (a no-op until a plugin needs files).
RUN uv run --no-sync --module livekit.agents download-files
COPY . .
RUN uv sync --locked --no-dev

FROM base
ARG UID=10001
RUN adduser --disabled-password --gecos "" --home "/app" --shell "/sbin/nologin" --uid "${UID}" appuser
COPY --from=build --chown=appuser:appuser /app /app
WORKDIR /app
USER appuser
# LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are injected by LiveKit
# Cloud at runtime. On k3s, pass them as env from a Secret.
CMD ["uv", "run", "--no-sync", "python", "-m", "milkman.main", "start"]
