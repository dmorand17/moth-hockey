import re

from moth_agent.instructions import build_instructions, keyterms_from

STATE = {
    "home": {
        "name": "Blue",
        "score": 0,
        "roster": [{"name": "Doug Morand", "number": 12, "position": "forward"}],
    },
    "away": {
        "name": "Yellow",
        "score": 0,
        "roster": [{"name": "Sammy Goldfinger", "number": None, "position": "forward"}],
    },
    "period": "first period",
    "clock": "17:00",
}


def test_instructions_and_keyterms_carry_the_rosters():
    text = build_instructions(STATE)
    assert re.search(r"Blue \(home\): 12 Doug Morand", text)
    assert re.search(r"Yellow \(away\): Sammy Goldfinger", text)
    assert re.search(r"short call like a rink scorekeeper", text)
    assert "Goldfinger" in keyterms_from(STATE)
    # Command words lead the list so the 100-term cap never drops them.
    assert keyterms_from(STATE)[:2] == ["goal", "penalty"]
    assert re.search(r'mishears "goal"', text)


def test_instructions_keep_say_again_for_unclear_speech_only():
    text = build_instructions(None)
    assert re.search(r"can't do that by voice and to use the screen", text)
    assert re.search(r"I only keep score\.", text)
    assert re.search(
        r'Only if the turn is empty or you could not make out the words, say "Say again\?"', text
    )
    assert not re.search(r'not about scorekeeping, say "Say again\?"', text)


def test_without_state_the_prompt_asks_for_get_game_state():
    assert "Call get_game_state first to learn the teams and rosters." in build_instructions(None)
    assert keyterms_from(None) == []


def test_keyterms_cap_at_100_and_skip_short_name_parts():
    roster = [{"name": f"Player{i} Al", "number": i, "position": "forward"} for i in range(150)]
    big = {**STATE, "home": {"name": "Blue", "score": 0, "roster": roster}}
    terms = keyterms_from(big)
    assert len(terms) == 100
    assert "Al" not in terms
