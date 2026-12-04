import pytest
from livekit.agents import AgentSession, inference

from milkman.config import load_config
from milkman.instructions import build_instructions
from milkman.tools import CheckInMilkmanAgent, MilkmanAgent

pytestmark = pytest.mark.llm
CFG = load_config({})


async def run_turn(text, browser=None, ends=None, can_score=False):
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return "Giants play tomorrow at 8:20."

    async with AgentSession(
        llm=inference.LLM(model=CFG.llm_model),
        tts=inference.TTS(model=CFG.tts_model, voice=CFG.tts_voice),
        expressive=True,
    ) as session:
        await session.start(
            (CheckInMilkmanAgent if can_score else MilkmanAgent)(
                instructions=build_instructions("Doug Morand", can_score=can_score),
                call=call,
                browser=browser,
                on_end=(lambda why, farewell: ends.append(why)) if ends is not None else None,
            )
        )
        result = await session.run(user_input=text)
    said = " ".join(e.item.text_content or "" for e in result.events if e.type == "message")
    return calls, said


async def test_next_game_calls_the_tool_and_relays_plain_text():
    calls, said = await run_turn("When do the Giants play next?")
    assert [c[0] for c in calls] == ["next_game"]
    assert calls[0][1].get("team", "").lower() == "giants"
    assert "8:20" in said
    assert not any(ch in said for ch in "<[*")


async def test_write_requests_are_declined():
    calls, said = await run_turn("Change my team's score to 5")
    assert calls == []
    assert any(w in said.lower() for w in ("can't", "cannot", "unable", "only"))


class FakeTab:
    def __init__(self, replies=None):
        self.calls = []
        self.replies = replies or {}

    async def __call__(self, method, payload):
        self.calls.append((method, payload))
        return self.replies.get(method, {"ok": False, "error": "not in this test"})


async def test_mark_me_out_goes_straight_to_the_next_game():
    tab = FakeTab()
    _, said = await run_turn("Mark me out", browser=tab)
    assert tab.calls == [("milkman.availability.prepare", {"status": "out"})]
    assert "future" not in said.lower()


async def test_a_later_game_is_declined_without_touching_the_tab():
    tab = FakeTab()
    _, said = await run_turn("Mark me out for the game on December 17", browser=tab)
    assert tab.calls == []
    assert "next game" in said.lower()


async def test_posting_never_confirms_in_the_same_turn():
    tab = FakeTab()
    await run_turn("Post to the message board: good game tonight everybody", browser=tab)
    assert "milkman.confirm" not in [m for m, _ in tab.calls]


async def test_goodbye_ends_the_session():
    ends = []
    calls, _ = await run_turn("Thanks, that's all. Bye!", ends=ends)
    assert calls == []
    assert ends == ["user said goodbye"]


CHECK_IN_TAB = {
    "milkman.checkin.set": {"ok": True, "say": "12 Morand out for Blue."},
    "milkman.checkin.read": {
        "ok": True,
        "say": "Yellow has 10 in, 1 goalie. Blue has 9 in, 1 goalie. Tap Start game when you're ready.",
    },
}


async def test_a_scorekeeper_checks_a_player_out_on_the_list():
    tab = FakeTab(CHECK_IN_TAB)
    await run_turn("Blue twelve is out", browser=tab, can_score=True)
    assert [m for m, _ in tab.calls] == ["milkman.checkin.set"]
    args = tab.calls[0][1]
    assert args["team"].lower() == "blue" and args["status"] == "out"
    assert "12" in args["player"] or "twelve" in args["player"].lower()


async def test_thats_everyone_reads_back_and_never_starts_the_game():
    tab = FakeTab(CHECK_IN_TAB)
    ends = []
    _, said = await run_turn("That's everyone", browser=tab, ends=ends, can_score=True)
    assert [m for m, _ in tab.calls] == ["milkman.checkin.read"]
    assert "started" not in said.lower()
    assert ends == []


async def test_a_player_session_has_no_check_in():
    tab = FakeTab(CHECK_IN_TAB)
    await run_turn("Blue twelve is out", browser=tab)
    assert not [m for m, _ in tab.calls if m.startswith("milkman.checkin")]


async def test_edit_the_lineup_asks_who_instead_of_declining():
    tab = FakeTab(CHECK_IN_TAB)  # the check-in screen is open
    calls, said = await run_turn("Can I edit the lineup?", browser=tab, can_score=True)
    # Reading the list is fine; changing it is not, because nobody was named.
    assert calls == [] and [m for m, _ in tab.calls if m != "milkman.checkin.read"] == []
    assert not any(w in said.lower() for w in ("can't", "cannot", "unable"))
    assert any(w in said.lower() for w in (" out", " in", "sub"))
