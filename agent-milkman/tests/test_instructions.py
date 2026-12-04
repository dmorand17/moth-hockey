import re
from datetime import UTC, datetime

from milkman.instructions import build_instructions, greeting

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


def test_instructions_branch_on_whether_the_user_is_linked_to_a_player():
    assert re.search(r"Doug Morand.*linked to a player", build_instructions("Doug Morand", NOW), re.S)
    assert re.search(r"not linked to a player.*ask which team or player", build_instructions(None, NOW), re.S)
    assert "Wednesday, December 2 at 10:00 AM Eastern time" in build_instructions(None, NOW)


def test_greeting_is_one_short_line_with_the_first_name():
    assert greeting("Doug Morand") == "Hey Doug, Virtual Milkman here. What can I do for you?"
    assert greeting(None) == "Hey, Virtual Milkman here. What can I do for you?"


def test_prompt_uses_the_persona_name():
    p = build_instructions("Doug Morand", NOW, "Milk Duds")
    assert "You are Milk Duds" in p and "it is Milk Duds" in p
    assert "You are Virtual Milkman" in build_instructions("Doug Morand", NOW)


def test_prompt_allows_only_the_next_game_a_readback_and_a_yes():
    p = build_instructions("Doug Morand", NOW)
    flat = " ".join(p.split())
    assert "only their next game" in flat
    assert "current game or a future game" not in flat
    assert "read the message back word for word" in flat.lower()
    assert "Only after they clearly say yes" in p
    assert "cannot edit or delete posts" in p
    assert "cannot be marked in or out of games or post" in build_instructions(None, NOW)


def test_prompt_ends_the_session_on_goodbye():
    p = build_instructions("Doug Morand", NOW)
    assert "end_session" in p
    assert "bye" in p.lower()


def test_check_in_section_only_for_scorekeepers():
    on = build_instructions("Doug Morand", NOW, can_score=True)
    off = build_instructions("Doug Morand", NOW)
    assert "check-in" in on and "Tap Start game" in on
    assert "check-in" not in off and "Tap Start game" not in off
