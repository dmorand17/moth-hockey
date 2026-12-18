"""LiveKit Inference models and voices for a Milkman session.

Admins type any id on /admin/settings (lib/milkman/models.ts). The agent checks the
shape of every id in the dispatch metadata, falls back to env defaults for
anything malformed, and asks LiveKit Inference to fall back to those defaults
if a chosen model fails mid-session (see fallbacks()).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .config import Config

# Must match DEFAULT_MODELS in lib/milkman/models.ts.
DEFAULT_MODELS = {
    "stt": "deepgram/nova-3",
    "stt_language": "en",
    "llm": "google/gemma-4-31b-it",
    "tts": "fishaudio/s2.1-pro",
    "tts_voice": "536d3a5e000945adb7038665781a4aca",
}

# Shapes only; must match ID_PATTERNS in lib/milkman/models.ts (tests check).
_MODEL_ID = re.compile(r"^[a-z0-9-]+/[A-Za-z0-9._-]{1,80}$")
ID_PATTERNS = {
    "stt": _MODEL_ID,
    "stt_language": re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$"),
    "llm": _MODEL_ID,
    "tts": _MODEL_ID,
    "tts_voice": re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$"),
}


# Speaking rate for the voices that take a numeric speed multiplier on LiveKit
# Inference (Fish Audio and Cartesia). Other providers shape speed differently,
# so they keep their default.
TTS_SPEED = 1.15
_SPEED_PROVIDERS = ("fishaudio/", "cartesia/")


def tts_options(model: str) -> dict[str, Any]:
    """extra_kwargs for inference.TTS: the speed, where the provider takes one."""
    return {"speed": TTS_SPEED} if model.startswith(_SPEED_PROVIDERS) else {}


def is_valid_id(slot: str, value: str) -> bool:
    return bool(ID_PATTERNS[slot].match(value))


@dataclass(frozen=True)
class SessionModels:
    stt: str
    stt_language: str
    llm: str
    tts: str
    tts_voice: str


def env_defaults(config: Config) -> SessionModels:
    """Config values if they're well formed, otherwise the code defaults."""

    def pick(slot: str, value: str) -> str:
        return value if is_valid_id(slot, value) else DEFAULT_MODELS[slot]

    return SessionModels(
        stt=pick("stt", config.stt_model),
        stt_language=pick("stt_language", config.stt_language),
        llm=pick("llm", config.llm_model),
        tts=pick("tts", config.tts_model),
        tts_voice=pick("tts_voice", config.tts_voice),
    )


def resolve_models(raw: Any, config: Config) -> SessionModels:
    """Apply well-formed metadata over env defaults. Malformed or missing fields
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
        if isinstance(value, str) and is_valid_id(slot, value.strip()):
            out[slot] = value.strip()
    return SessionModels(**out)


def fallbacks(chosen: SessionModels, base: SessionModels) -> dict[str, Any]:
    """The env defaults as backups, only where the admin's choice differs: a mistyped or
    retired model then falls back to a known-good one instead of breaking the session."""
    tts_differs = (chosen.tts, chosen.tts_voice) != (base.tts, base.tts_voice)
    return {
        "stt": base.stt if chosen.stt != base.stt else None,
        "llm": base.llm if chosen.llm != base.llm else None,
        "tts": {"model": base.tts, "voice": base.tts_voice, "extra_kwargs": tts_options(base.tts)}
        if tts_differs
        else None,
    }
