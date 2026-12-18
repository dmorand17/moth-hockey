import json
import re
from pathlib import Path

import pytest

from milkman import rpc
from milkman.rpc import ConfirmGate, is_affirmative, make_browser_call
from milkman.tools import MilkmanAgent

APP_RPC = Path(__file__).resolve().parents[3] / "web/lib/milkman/rpc.ts"


def test_method_names_match_the_app_contract():
    block = re.search(r"MILKMAN_RPC = \{([^}]+)\}", APP_RPC.read_text()).group(1)
    names = sorted(re.findall(r'"(milkman\.[a-zA-Z.]+)"', block))
    assert sorted(rpc.MILKMAN_RPC.values()) == names


@pytest.mark.parametrize(
    "text",
    [
        "Yes",
        "yeah",
        "Yep, go ahead",
        "yes please.",
        "Sure!",
        "Post it",
        "okay",
        "that's right",
        "mark me in",
        "mark me out",
    ],
)
def test_short_yeses_are_affirmative(text):
    assert is_affirmative(text)


@pytest.mark.parametrize(
    "text",
    [
        "",
        "no",
        "yes but change it to tomorrow",
        "yes the giants game not that one",
        "cancel",
        "wait",
        "what",
        "um maybe",
        "no yes",
    ],
)
def test_everything_else_is_not(text):
    assert not is_affirmative(text)


def test_gate_needs_a_yes_heard_after_arming_and_is_single_use():
    gate = ConfirmGate()
    assert gate.take_confirmed() is None
    gate.arm("a")
    assert gate.take_confirmed() is None  # no answer yet
    gate.on_user_transcript("yes")
    assert gate.take_confirmed() == "a"
    assert gate.take_confirmed() is None


def test_gate_a_non_yes_disarms_and_a_later_yes_does_not_revive_it():
    gate = ConfirmGate()
    gate.arm("a")
    gate.on_user_transcript("actually make it Thursday")
    gate.on_user_transcript("yes")
    assert gate.take_confirmed() is None
    gate.arm("b")
    gate.clear()
    gate.on_user_transcript("yes")
    assert gate.take_confirmed() is None


class FakeTab:
    def __init__(self, replies):
        self.replies = replies
        self.calls = []

    async def __call__(self, method, payload):
        self.calls.append((method, payload))
        return self.replies.get(method, {"ok": False, "error": "no reply"})


async def test_mark_availability_prepares_and_cannot_be_confirmed_without_a_spoken_yes():
    tab = FakeTab(
        {
            "milkman.availability.prepare": {
                "ok": True,
                "say": "Mark you out for tonight at 8:20 PM against Giants.",
                "pendingId": "p1",
            },
            "milkman.confirm": {"ok": True, "say": "Done. You're out."},
        }
    )
    gate = ConfirmGate()
    out = await rpc.mark_availability(tab, gate, "out")
    assert out.startswith("CONFIRM: Mark you out")
    # Only in or out: the tab always uses the next game.
    assert tab.calls[0] == ("milkman.availability.prepare", {"status": "out"})

    # The model tries to confirm in the same turn: refused, nothing sent to the tab.
    assert (await rpc.confirm_action(tab, gate)).startswith("NOT CONFIRMED")
    assert len(tab.calls) == 1

    gate.on_user_transcript("yes")
    assert await rpc.confirm_action(tab, gate) == "Done. You're out."
    assert tab.calls[1] == ("milkman.confirm", {"pendingId": "p1"})
    assert (await rpc.confirm_action(tab, gate)).startswith("NOT CONFIRMED")  # replay refused


async def test_post_to_board_relays_the_exact_text_and_needs_a_yes():
    tab = FakeTab({"milkman.board.prepare": {"ok": True, "say": "Good game boys", "pendingId": "p2"}})
    gate = ConfirmGate()
    out = await rpc.post_to_board(tab, gate, "Good game boys")
    assert '"Good game boys"' in out
    assert tab.calls[0] == ("milkman.board.prepare", {"body": "Good game boys"})
    gate.on_user_transcript("no wait, add a thanks")
    assert (await rpc.confirm_action(tab, gate)).startswith("NOT CONFIRMED")


async def test_asks_and_errors_are_relayed_and_a_new_prepare_drops_the_old_gate():
    tab = FakeTab(
        {
            "milkman.availability.prepare": {"ok": False, "ask": "In or out?"},
            "milkman.board.prepare": {"ok": False, "error": "Only linked players can post to the board."},
        }
    )
    gate = ConfirmGate()
    gate.arm("old")
    assert await rpc.mark_availability(tab, gate, "out") == "ASK: In or out?"
    gate.on_user_transcript("yes")
    assert gate.take_confirmed() is None
    assert await rpc.post_to_board(tab, gate, "hi") == "Only linked players can post to the board."


async def test_show_page_and_cancel_go_through_the_tab():
    tab = FakeTab(
        {
            "milkman.navigate": {"ok": True, "say": "Opened standings."},
            "milkman.cancel": {"ok": True, "say": "Cancelled."},
        }
    )
    gate = ConfirmGate()
    assert await rpc.show_page(tab, "standings") == "Opened standings."
    assert tab.calls[0] == ("milkman.navigate", {"page": "standings"})
    gate.arm("x")
    assert await rpc.cancel_action(tab, gate) == "Cancelled."
    gate.on_user_transcript("yes")
    assert gate.take_confirmed() is None


class FakeLocal:
    def __init__(self, result=None, error=None):
        self.result, self.error, self.seen = result, error, None

    async def perform_rpc(self, **kwargs):
        self.seen = kwargs
        if self.error:
            raise self.error
        return self.result


async def test_browser_call_sends_json_to_the_tab_and_survives_failures():
    local = FakeLocal(json.dumps({"ok": True, "say": "hi"}))
    call = make_browser_call(local, "fan-1", 5.0)
    assert await call("milkman.navigate", {"page": "stats"}) == {"ok": True, "say": "hi"}
    assert local.seen == {
        "destination_identity": "fan-1",
        "method": "milkman.navigate",
        "payload": '{"page": "stats"}',
        "response_timeout": 5.0,
    }
    down = make_browser_call(FakeLocal(error=RuntimeError("gone")), "fan-1")
    assert "couldn't reach your browser tab" in (await down("x", {}))["error"]
    junk = make_browser_call(FakeLocal("not json"), "fan-1")
    assert (await junk("x", {}))["ok"] is False


async def test_agent_tools_without_a_bridge_say_so_instead_of_crashing():
    agent = MilkmanAgent(instructions="", call=None)
    out = await agent.mark_availability(None, status="out")
    assert "couldn't reach your browser tab" in out


async def test_agent_tools_run_the_flow_with_a_shared_gate():
    tab = FakeTab(
        {
            "milkman.board.prepare": {"ok": True, "say": "Nice one", "pendingId": "p9"},
            "milkman.confirm": {"ok": True, "say": "Posted."},
        }
    )
    gate = ConfirmGate()
    agent = MilkmanAgent(instructions="", call=None, browser=tab, gate=gate)
    assert "Nice one" in await agent.post_to_board(None, message="Nice one")
    assert (await agent.confirm_action(None)).startswith("NOT CONFIRMED")
    gate.on_user_transcript("yes")
    assert await agent.confirm_action(None) == "Posted."


async def test_check_in_wrappers_send_the_spoken_words_to_the_tab():
    tab = FakeTab(
        {
            "milkman.checkin.read": {"ok": True, "say": "Blue has 9 in, 1 goalie."},
            "milkman.checkin.set": {"ok": True, "say": "12 Morand out for Blue."},
            "milkman.checkin.addSub": {
                "ok": False,
                "ask": "Is Jordan Lee playing forward, defense, or goalie?",
            },
        }
    )
    assert await rpc.checkin_status(tab) == "Blue has 9 in, 1 goalie."
    assert await rpc.checkin_set(tab, "Blue", "twelve", "out") == "12 Morand out for Blue."
    assert await rpc.checkin_add_sub(tab, "Blue", "Jordan Lee", None) == (
        "ASK: Is Jordan Lee playing forward, defense, or goalie?"
    )
    assert tab.calls == [
        ("milkman.checkin.read", {}),
        ("milkman.checkin.set", {"team": "Blue", "player": "twelve", "status": "out"}),
        ("milkman.checkin.addSub", {"team": "Blue", "player": "Jordan Lee", "position": None}),
    ]
