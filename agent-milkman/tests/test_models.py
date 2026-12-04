import re
from pathlib import Path
from types import SimpleNamespace

from milkman.models import (
    DEFAULT_MODELS,
    LLM_MODELS,
    STT_LANGUAGES,
    STT_MODELS,
    TTS_MODELS,
    TTS_VOICES,
    resolve_models,
)

APP = Path(__file__).resolve().parents[2] / "lib/milkman/models.ts"


def _ids(const: str) -> list[str]:
    text = APP.read_text()
    block = re.search(rf"export const {const}[^=]*= \[([\s\S]*?)\];", text).group(1)
    return re.findall(r'id: "([^"]+)"', block)


def test_allowlists_match_the_app():
    assert list(STT_MODELS) == _ids("STT_MODELS")
    assert list(STT_LANGUAGES) == _ids("STT_LANGUAGES")
    assert list(LLM_MODELS) == _ids("LLM_MODELS")
    assert list(TTS_MODELS) == _ids("TTS_MODELS")
    assert list(TTS_VOICES) == _ids("TTS_VOICES")


def test_requested_stt_models_are_present():
    for model in (
        "deepgram/nova-3",
        "meta/muse-voice-transcribe-1.0",
        "assemblyai/universal-3-6-pro",
        "cartesia/ink-whisper",
    ):
        assert model in STT_MODELS


def _config(**over):
    base = dict(
        stt_model=DEFAULT_MODELS["stt"],
        stt_language=DEFAULT_MODELS["stt_language"],
        llm_model=DEFAULT_MODELS["llm"],
        tts_model=DEFAULT_MODELS["tts"],
        tts_voice=DEFAULT_MODELS["tts_voice"],
    )
    base.update(over)
    return SimpleNamespace(**base)


def test_resolve_uses_env_defaults_and_drops_unknown_ids():
    cfg = _config()
    assert resolve_models(None, cfg).stt == DEFAULT_MODELS["stt"]
    got = resolve_models({"stt": "cartesia/ink-whisper", "llm": "evil/pwn", "tts": "fishaudio/s3-pro"}, cfg)
    assert (got.stt, got.llm, got.tts) == (
        "cartesia/ink-whisper",
        DEFAULT_MODELS["llm"],
        "fishaudio/s3-pro",
    )


def test_resolve_prefers_allowlisted_env_over_code_defaults():
    cfg = _config(stt_model="assemblyai/universal-3-6-pro")
    assert resolve_models({}, cfg).stt == "assemblyai/universal-3-6-pro"
    cfg = _config(stt_model="not-a-model")
    assert resolve_models(None, cfg).stt == DEFAULT_MODELS["stt"]
