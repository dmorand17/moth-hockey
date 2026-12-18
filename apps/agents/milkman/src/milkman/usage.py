"""Session usage reporter for the app's cost tracker (docs/COSTS.md).

A Python port of lib/usage/report.ts: keep the two in step. It maps
`session.usage.model_usage` to the payload of POST /api/admin/usage/ingest.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

import httpx

AGENT_SESSION_MODEL = "livekit/agent-session"
TIMEOUT_SECONDS = 8.0


@dataclass(frozen=True)
class ReportResult:
    ok: bool
    status: int | None = None
    error: str | None = None


def model_label(provider: str | None, model: str | None) -> str:
    """Price-table id, e.g. "deepgram/nova-3". Inference reports provider "livekit"."""
    m = model or "unknown"
    if "/" in m:
        return m
    return f"{provider}/{m}" if provider and provider != "livekit" else m


def events_from_model_usage(model_usage: Iterable[Any]) -> list[dict[str, Any]]:
    """Cumulative per-model usage to ingest events. LLM input tokens include cached
    tokens, so billable input is input - cached. Zero rows and other usage types
    (interruption, end of turn) are dropped."""
    events: list[dict[str, Any]] = []

    def push(usage: Any, metric: str, quantity: float) -> None:
        if not math.isfinite(quantity) or quantity <= 0:
            return
        events.append(
            {
                "model": model_label(usage.provider, usage.model),
                "provider": usage.provider,
                "metric": metric,
                "quantity": quantity,
            }
        )

    for u in model_usage:
        kind = getattr(u, "type", None)
        if kind == "llm_usage":
            push(u, "llm_input_tokens", max(0, u.input_tokens - u.input_cached_tokens))
            push(u, "llm_cached_tokens", u.input_cached_tokens)
            push(u, "llm_output_tokens", u.output_tokens)
        elif kind == "stt_usage":
            push(u, "stt_audio_seconds", u.audio_duration)
        elif kind == "tts_usage":
            push(u, "tts_characters", u.characters_count)
            push(u, "tts_audio_seconds", u.audio_duration)
    return events


async def report_session_usage(
    *,
    url: str,
    token: str,
    source: str,
    session_id: str,
    game_id: str | None,
    user_id: str | None,
    session_seconds: float,
    model_usage: Iterable[Any],
    client: httpx.AsyncClient | None = None,
) -> ReportResult:
    """Never raises: usage reporting must not break a session shutdown."""
    events = events_from_model_usage(model_usage)
    if session_seconds > 0:
        events.append(
            {
                "model": AGENT_SESSION_MODEL,
                "provider": "livekit",
                "metric": "agent_session_minutes",
                "quantity": session_seconds / 60,
            }
        )
    if not events:
        return ReportResult(ok=True)
    body = {
        "source": source,
        "session_id": session_id,
        "user_id": user_id,
        "game_id": game_id,
        "events": events,
    }
    try:
        async with client or httpx.AsyncClient() as http:
            res = await http.post(
                url, json=body, headers={"authorization": f"Bearer {token}"}, timeout=TIMEOUT_SECONDS
            )
        return ReportResult(ok=res.is_success, status=res.status_code)
    except Exception as e:  # never raise from shutdown
        return ReportResult(ok=False, error=str(e) or type(e).__name__)
