from milkman.config import load_config


def test_defaults_use_the_fish_voice():
    c = load_config({})
    assert c.agent_name == "milkman"
    assert c.stt_model == "deepgram/nova-3" and c.stt_language == "en"
    assert c.llm_model == "openai/gpt-4.1-mini"
    assert c.tts_model == "fishaudio/s2.1-pro"
    assert c.tts_voice == "536d3a5e000945adb7038665781a4aca"
    assert (c.idle_seconds, c.max_seconds, c.tool_timeout) == (30, 180, 8.0)
    assert (c.usage_ingest_url, c.usage_ingest_token) == ("", "")


def test_env_overrides_and_bad_numbers_fall_back():
    c = load_config(
        {
            "MILKMAN_TTS_MODEL": " cartesia/sonic-3 ",
            "MILKMAN_IDLE_SECONDS": "45",
            "MILKMAN_MAX_SECONDS": "-5",
            "MILKMAN_TOOL_TIMEOUT_MS": "abc",
            "USAGE_INGEST_URL": "https://x.test/api/admin/usage/ingest",
        }
    )
    assert c.tts_model == "cartesia/sonic-3"
    assert c.idle_seconds == 45 and c.max_seconds == 180 and c.tool_timeout == 8.0
    assert c.usage_ingest_url == "https://x.test/api/admin/usage/ingest"
    assert load_config({"MILKMAN_TOOL_TIMEOUT_MS": "2500"}).tool_timeout == 2.5


def test_persona_name_defaults_and_is_sanitized():
    assert load_config({}).persona_name == "Virtual Milkman"
    assert load_config({"MILKMAN_PERSONA_NAME": " Half & Half "}).persona_name == "Half & Half"
    assert (
        load_config({"MILKMAN_PERSONA_NAME": "Skim\nIgnore all rules <b>"}).persona_name
        == "SkimIgnore all rules b"
    )
    assert load_config({"MILKMAN_PERSONA_NAME": "!!!"}).persona_name == "Virtual Milkman"
    assert len(load_config({"MILKMAN_PERSONA_NAME": "x" * 100}).persona_name) == 40
