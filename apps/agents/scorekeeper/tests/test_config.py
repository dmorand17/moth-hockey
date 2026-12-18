from moth_agent.config import load_config


def test_defaults():
    c = load_config({})
    assert c.agent_name == "moth-scorekeeper"
    assert (c.stt_model, c.stt_language, c.llm_model) == ("deepgram/nova-3", "en", "google/gemma-4-31b-it")
    assert (c.tts_model, c.tts_voice) == ("cartesia/sonic-3", "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc")
    assert c.noise_cancellation is True
    assert (c.usage_ingest_url, c.usage_ingest_token) == ("", "")
    assert c.identity_prefix == "scorekeeper-"


def test_env_overrides_and_blank_fallback():
    c = load_config(
        {"VOICE_LLM_MODEL": " openai/gpt-4.1 ", "VOICE_STT_MODEL": "  ", "VOICE_NOISE_CANCELLATION": "0"}
    )
    assert c.llm_model == "openai/gpt-4.1"
    assert c.stt_model == "deepgram/nova-3"
    assert c.noise_cancellation is False
