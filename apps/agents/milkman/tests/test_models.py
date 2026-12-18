from pathlib import Path
from types import SimpleNamespace

from milkman.models import DEFAULT_MODELS, ID_PATTERNS, fallbacks, is_valid_id, resolve_models, tts_options

APP = Path(__file__).resolve().parents[3] / "web/lib/milkman/models.ts"


def test_id_patterns_match_the_app():
    text = APP.read_text()
    for pattern in ID_PATTERNS.values():
        js = pattern.pattern.replace("/", "\\/")
        assert f"/{js}/" in text, js


def test_well_formed_ids_pass_and_malformed_ones_dont():
    assert is_valid_id("tts", "inworld/inworld-tts-2")
    assert is_valid_id("tts_voice", "Edward")
    assert is_valid_id("stt_language", "en-US")
    assert not is_valid_id("stt", "not-a-model")
    assert not is_valid_id("tts_voice", "fishaudio/s2.1-pro:abc")
    assert not is_valid_id("llm", "openai/gpt-4.1-mini ")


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


def test_resolve_takes_unlisted_ids_and_drops_malformed_ones():
    cfg = _config()
    assert resolve_models(None, cfg).stt == DEFAULT_MODELS["stt"]
    got = resolve_models(
        {"stt": "acme/new-stt", "llm": "evil pwn", "tts": "inworld/inworld-tts-2", "ttsVoice": "Edward"}, cfg
    )
    assert (got.stt, got.llm, got.tts, got.tts_voice) == (
        "acme/new-stt",
        DEFAULT_MODELS["llm"],
        "inworld/inworld-tts-2",
        "Edward",
    )


def test_resolve_prefers_a_well_formed_env_value_over_code_defaults():
    assert resolve_models({}, _config(stt_model="acme/new-stt")).stt == "acme/new-stt"
    assert resolve_models(None, _config(stt_model="not-a-model")).stt == DEFAULT_MODELS["stt"]


def test_fallbacks_are_the_env_defaults_only_where_the_choice_differs():
    cfg = _config()
    base = resolve_models(None, cfg)
    assert fallbacks(base, base) == {"stt": None, "llm": None, "tts": None}
    chosen = resolve_models(
        {"tts": "inworld/inworld-tts-2", "ttsVoice": "Edward", "llm": "openai/gpt-5.4-mini"}, cfg
    )
    assert fallbacks(chosen, base) == {
        "stt": None,
        "llm": DEFAULT_MODELS["llm"],
        "tts": {
            "model": DEFAULT_MODELS["tts"],
            "voice": DEFAULT_MODELS["tts_voice"],
            "extra_kwargs": {"speed": 1.15},
        },
    }
    # Same model, new voice: the old voice is still a useful backup.
    only_voice = resolve_models({"ttsVoice": "Edward"}, cfg)
    assert fallbacks(only_voice, base)["tts"] == {
        "model": DEFAULT_MODELS["tts"],
        "voice": DEFAULT_MODELS["tts_voice"],
        "extra_kwargs": {"speed": 1.15},
    }


def test_tts_speed_only_for_providers_with_a_numeric_speed():
    assert tts_options("fishaudio/s2.1-pro") == {"speed": 1.15}
    assert tts_options("cartesia/sonic-3") == {"speed": 1.15}
    # Inworld, Rime, Gradium and xAI take speed in other shapes; leave them at their default.
    assert tts_options("inworld/inworld-tts-2") == {}
    assert tts_options("rime/coda") == {}
