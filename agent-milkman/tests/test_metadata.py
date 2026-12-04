import json

from milkman.metadata import MilkmanMetadata, parse_metadata


def test_accepts_the_app_payload_and_trims_the_url():
    raw = json.dumps(
        {
            "userId": "u",
            "playerId": None,
            "playerName": None,
            "toolPass": "p",
            "toolsUrl": "https://a.test/api/milkman/tools/",
        }
    )
    assert parse_metadata(raw) == MilkmanMetadata(
        user_id="u",
        player_id=None,
        player_name=None,
        tool_pass="p",
        tools_url="https://a.test/api/milkman/tools",
    )


def test_rejects_junk():
    assert parse_metadata(None) is None
    assert parse_metadata("not json") is None
    assert parse_metadata(json.dumps({"userId": "u", "toolPass": "p", "toolsUrl": "ftp://x"})) is None
    assert parse_metadata(json.dumps({"toolPass": "p", "toolsUrl": "https://x"})) is None
    assert parse_metadata(json.dumps(["not", "an", "object"])) is None


def test_keeps_the_models_object_without_validating_it():
    raw = json.dumps(
        {
            "userId": "u",
            "toolPass": "p",
            "toolsUrl": "https://a.test/api/milkman/tools",
            "models": {"stt": "cartesia/ink-whisper", "llm": "nope"},
        }
    )
    meta = parse_metadata(raw)
    assert meta.models == {"stt": "cartesia/ink-whisper", "llm": "nope"}
    empty = {"userId": "u", "toolPass": "p", "toolsUrl": "https://a.test/x"}
    assert parse_metadata(json.dumps(empty)).models == {}


def test_can_score_is_true_only_when_the_app_says_so():
    base = {"userId": "u", "toolPass": "p", "toolsUrl": "https://a.test/api/milkman/tools"}
    assert parse_metadata(json.dumps({**base, "canScore": True})).can_score is True
    assert parse_metadata(json.dumps(base)).can_score is False
    assert parse_metadata(json.dumps({**base, "canScore": "yes"})).can_score is False
