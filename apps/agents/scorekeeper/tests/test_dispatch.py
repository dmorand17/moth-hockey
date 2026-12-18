import json

from moth_agent.dispatch import DispatchInfo, parse_dispatch_metadata

GAME = "9f79815c-89c0-453b-8187-da42399495dd"
USER = "0b1c2d3e-4f50-4617-8899-aabbccddeeff"


def test_dispatch_metadata_gives_the_game_and_user_ids():
    info = parse_dispatch_metadata(json.dumps({"gameId": GAME, "userId": USER}))
    assert info == DispatchInfo(game_id=GAME, user_id=USER)


def test_bad_dispatch_metadata_gives_nulls_instead_of_raising():
    none = DispatchInfo(game_id=None, user_id=None)
    for raw in (None, "", "not json", "null", "[1]", json.dumps({"gameId": "moth-game-1", "userId": 7})):
        assert parse_dispatch_metadata(raw) == none
