"""Runtime configuration, from env.

Defaults use LiveKit Inference model strings, so no provider keys are needed.
LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are read by the SDK itself
(LiveKit Cloud injects them).
"""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from dotenv import load_dotenv


@dataclass(frozen=True)
class Config:
    # Must match LIVEKIT_AGENT_NAME in the Next.js app: the token dispatches this name.
    agent_name: str
    stt_model: str
    stt_language: str
    llm_model: str
    tts_model: str
    tts_voice: str
    # ai-coustics enhancement on the scorekeeper's audio.
    noise_cancellation: bool
    # Cost tracker ingest (docs/COSTS.md). Reporting is off unless both are set.
    usage_ingest_url: str
    usage_ingest_token: str
    # Only these participant identities may drive the agent (set by the app's token route).
    identity_prefix: str = "scorekeeper-"


# Speaking rate for the voices that take a numeric speed multiplier on LiveKit
# Inference (Fish Audio and Cartesia). Other providers shape speed differently,
# so they keep their default.
TTS_SPEED = 1.15
_SPEED_PROVIDERS = ("fishaudio/", "cartesia/")


def tts_options(model: str) -> dict[str, Any]:
    """extra_kwargs for inference.TTS: the speed, where the provider takes one."""
    return {"speed": TTS_SPEED} if model.startswith(_SPEED_PROVIDERS) else {}


def load_config(env: Mapping[str, str] | None = None) -> Config:
    if env is None:
        load_dotenv(".env.local")
        env = os.environ

    def get(key: str, default: str) -> str:
        value = (env.get(key) or "").strip()
        return value or default

    return Config(
        agent_name=get("LIVEKIT_AGENT_NAME", "moth-scorekeeper"),
        stt_model=get("VOICE_STT_MODEL", "deepgram/nova-3"),
        stt_language=get("VOICE_STT_LANGUAGE", "en"),
        llm_model=get("VOICE_LLM_MODEL", "google/gemma-4-31b-it"),
        tts_model=get("VOICE_TTS_MODEL", "cartesia/sonic-3"),
        tts_voice=get("VOICE_TTS_VOICE", "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc"),
        noise_cancellation=get("VOICE_NOISE_CANCELLATION", "1") == "1",
        usage_ingest_url=get("USAGE_INGEST_URL", ""),
        usage_ingest_token=get("USAGE_INGEST_TOKEN", ""),
    )
