from moth_agent.config import tts_options


def test_tts_speed_only_for_providers_with_a_numeric_speed():
    assert tts_options("cartesia/sonic-3") == {"speed": 1.15}
    assert tts_options("fishaudio/s2.1-pro") == {"speed": 1.15}
    assert tts_options("inworld/inworld-tts-2") == {}
