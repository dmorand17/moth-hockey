import re
from datetime import UTC, datetime

from milkman.instructions import build_instructions, greeting

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


def test_instructions_branch_on_whether_the_user_is_linked_to_a_player():
    assert re.search(r"Doug Morand.*linked to a player", build_instructions("Doug Morand", NOW), re.S)
    assert re.search(r"not linked to a player.*ask which team or player", build_instructions(None, NOW), re.S)
    assert "Wednesday, December 2 at 10:00 AM Eastern time" in build_instructions(None, NOW)


def test_greeting_uses_the_first_name():
    assert greeting("Doug Morand") == "Hey Doug, Milkman here. What do you want to know?"
    assert greeting(None) == "Milkman here. What do you want to know?"
