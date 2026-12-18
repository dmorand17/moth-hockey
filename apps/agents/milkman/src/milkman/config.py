"""Runtime configuration, from env.

Defaults use LiveKit Inference model strings, so no provider keys are needed.
LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are read by the SDK itself
(LiveKit Cloud injects them).
"""

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass

from dotenv import load_dotenv

# Candidates: the Milkman, Virtual Milkman, Half & Half, Milk Duds, Skim, Cream of the Crop.
DEFAULT_PERSONA_NAME = "the Milkman"


@dataclass(frozen=True)
class Config:
    # What the assistant calls itself (the league's Milkman is Doug; this is his sidekick).
    persona_name: str
    # Must match MILKMAN_AGENT_NAME in the Next.js app.
    agent_name: str
    stt_model: str
    stt_language: str
    llm_model: str
    tts_model: str
    tts_voice: str
    # Leave after this long with no one talking.
    idle_seconds: float
    # Hard cap on one session, whatever is happening.
    max_seconds: float
    # Per-request timeout for the app's read-only data routes, in seconds.
    tool_timeout: float
    # Cost tracker ingest (docs/COSTS.md). Reporting is off unless both are set.
    usage_ingest_url: str
    usage_ingest_token: str


def load_config(env: Mapping[str, str] | None = None) -> Config:
    if env is None:
        load_dotenv(".env.local")
        env = os.environ

    def get(key: str, default: str) -> str:
        value = (env.get(key) or "").strip()
        return value or default

    def num(key: str, default: float) -> float:
        try:
            n = float(env.get(key) or "")
        except ValueError:
            return default
        return n if n > 0 and n != float("inf") else default

    persona = re.sub(r"[^\w &'.-]", "", get("MILKMAN_PERSONA_NAME", DEFAULT_PERSONA_NAME))[:40].strip()
    return Config(
        persona_name=persona or DEFAULT_PERSONA_NAME,
        agent_name=get("MILKMAN_AGENT_NAME", "milkman"),
        stt_model=get("MILKMAN_STT_MODEL", "deepgram/nova-3"),
        stt_language=get("MILKMAN_STT_LANGUAGE", "en"),
        llm_model=get("MILKMAN_LLM_MODEL", "google/gemma-4-31b-it"),
        tts_model=get("MILKMAN_TTS_MODEL", "fishaudio/s2.1-pro"),
        tts_voice=get("MILKMAN_TTS_VOICE", "536d3a5e000945adb7038665781a4aca"),
        idle_seconds=num("MILKMAN_IDLE_SECONDS", 30),
        max_seconds=num("MILKMAN_MAX_SECONDS", 180),
        tool_timeout=num("MILKMAN_TOOL_TIMEOUT_MS", 8000) / 1000,
        usage_ingest_url=get("USAGE_INGEST_URL", ""),
        usage_ingest_token=get("USAGE_INGEST_TOKEN", ""),
    )
