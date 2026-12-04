"""Shared allowlist of LiveKit Inference models the Milkman may run.

The admin settings page and the token route (lib/milkman/models.ts) only accept
these strings. The agent validates dispatch metadata against the same list and
falls back to env defaults for anything unknown.

Verified against LiveKit Inference docs
(https://docs.livekit.io/agents/models/inference/) on 2026-12-04.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .config import Config

# Must match DEFAULT_MODELS / OPTIONS in lib/milkman/models.ts.
DEFAULT_MODELS = {
    "stt": "deepgram/nova-3",
    "stt_language": "en",
    "llm": "openai/gpt-4.1-mini",
    "tts": "fishaudio/s2.1-pro",
    "tts_voice": "536d3a5e000945adb7038665781a4aca",
}

STT_MODELS = (
    "deepgram/nova-3",
    "meta/muse-voice-transcribe-1.0",
    "assemblyai/universal-3-6-pro",
    "cartesia/ink-whisper",
    "deepgram/flux-general-en",
    "cartesia/ink-2",
)
STT_LANGUAGES = ("en",)
LLM_MODELS = (
    "openai/gpt-4.1-mini",
    "openai/gpt-4.1",
    "openai/gpt-4o-mini",
    "openai/gpt-5.4-mini",
    "google/gemma-4-31b-it",
    "google/gemini-3.8-flash",
)
TTS_MODELS = (
    "fishaudio/s2.1-pro",
    "fishaudio/s3-pro",
    "fishaudio/s2-pro",
    "fishaudio/drama-3",
    "cartesia/sonic-3",
    "cartesia/sonic-3.6",
)
TTS_VOICES = (
    "536d3a5e000945adb7038665781a4aca",
    "bf322df2096a46f18c579d0baa36f41d",
    "9a9cf47702da476aa4629e2506d4a857",
    "79d0bd3e4e5444b18f7b6d89b5927bf1",
    "e3cd384158934cc9a01029cd7d278634",
    "933563129e564b19a115bedd57b7406a",
    "b347db033a6549378b48d00acb0d06cd",
)

ALLOWED = {
    "stt": frozenset(STT_MODELS),
    "stt_language": frozenset(STT_LANGUAGES),
    "llm": frozenset(LLM_MODELS),
    "tts": frozenset(TTS_MODELS),
    "tts_voice": frozenset(TTS_VOICES),
}


@dataclass(frozen=True)
class SessionModels:
    stt: str
    stt_language: str
    llm: str
    tts: str
    tts_voice: str


def env_defaults(config: Config) -> SessionModels:
    """Config values if they're on the allowlist, otherwise the code defaults."""

    def pick(slot: str, value: str) -> str:
        return value if value in ALLOWED[slot] else DEFAULT_MODELS[slot]

    return SessionModels(
        stt=pick("stt", config.stt_model),
        stt_language=pick("stt_language", config.stt_language),
        llm=pick("llm", config.llm_model),
        tts=pick("tts", config.tts_model),
        tts_voice=pick("tts_voice", config.tts_voice),
    )


def resolve_models(raw: Any, config: Config) -> SessionModels:
    """Apply allowlisted metadata over env defaults. Unknown or missing fields
    are ignored so a stale or partial dispatch still starts."""
    base = env_defaults(config)
    if not isinstance(raw, dict):
        return base
    keys = {
        "stt": "stt",
        "sttLanguage": "stt_language",
        "stt_language": "stt_language",
        "llm": "llm",
        "tts": "tts",
        "ttsVoice": "tts_voice",
        "tts_voice": "tts_voice",
    }
    out = base.__dict__.copy()
    for src, slot in keys.items():
        value = raw.get(src)
        if isinstance(value, str) and value.strip() in ALLOWED[slot]:
            out[slot] = value.strip()
    return SessionModels(**out)
