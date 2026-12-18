import json
from types import SimpleNamespace

from moth_agent.rpc import make_tool_caller, register_turn_rpcs


class FakeLocal:
    def __init__(self, rpc=None):
        self.handlers = {}
        self.rpc_calls = []
        self._rpc = rpc

    def register_rpc_method(self, method, handler):
        self.handlers[method] = handler

    async def perform_rpc(self, **kwargs):
        self.rpc_calls.append(kwargs)
        return await self._rpc(**kwargs)


class FakeSession:
    def __init__(self):
        self.log = []
        self.input = SimpleNamespace(set_audio_enabled=lambda on: self.log.append(("audio", on)))

    def interrupt(self):
        self.log.append("interrupt")

    def clear_user_turn(self):
        self.log.append("clear")

    def commit_user_turn(self):
        self.log.append("commit")


def rpc_data(caller):
    return SimpleNamespace(caller_identity=caller, payload="", request_id="r1", response_timeout=5.0)


async def test_end_turn_stops_listening_then_commits():
    local, session = FakeLocal(), FakeSession()
    register_turn_rpcs(local, session, "scorekeeper-u1")
    assert await local.handlers["end_turn"](rpc_data("scorekeeper-u1")) == "ok"
    assert session.log == [("audio", False), "commit"]


async def test_start_turn_interrupts_clears_and_listens():
    local, session = FakeLocal(), FakeSession()
    register_turn_rpcs(local, session, "scorekeeper-u1")
    assert await local.handlers["start_turn"](rpc_data("scorekeeper-u1")) == "ok"
    assert session.log == ["interrupt", "clear", ("audio", True)]


async def test_cancel_turn_stops_listening_and_clears():
    local, session = FakeLocal(), FakeSession()
    register_turn_rpcs(local, session, "scorekeeper-u1")
    assert await local.handlers["cancel_turn"](rpc_data("scorekeeper-u1")) == "ok"
    assert session.log == [("audio", False), "clear"]


async def test_turn_rpcs_from_anyone_else_are_denied():
    local, session = FakeLocal(), FakeSession()
    register_turn_rpcs(local, session, "scorekeeper-u1")
    for method in ("start_turn", "end_turn", "cancel_turn"):
        assert await local.handlers[method](rpc_data("someone-else")) == "denied"
    assert session.log == []


async def test_tool_caller_sends_the_rpc_to_the_scorekeeper():
    async def rpc(**kwargs):
        return '{"ok": true}'

    local = FakeLocal(rpc)
    call = make_tool_caller(local, "scorekeeper-u1", timeout=3.0)
    assert await call("record_goal", {"team": "Blue"}) == '{"ok": true}'
    assert local.rpc_calls == [
        {
            "destination_identity": "scorekeeper-u1",
            "method": "moth.record_goal",
            "payload": '{"team": "Blue"}',
            "response_timeout": 3.0,
        }
    ]


async def test_tool_caller_turns_a_timeout_into_a_spoken_error():
    async def rpc(**kwargs):
        raise TimeoutError()

    call = make_tool_caller(FakeLocal(rpc), "scorekeeper-u1")
    assert json.loads(await call("record_goal", {})) == {
        "ok": False,
        "error": "The scorekeeper screen did not respond. Nothing was recorded.",
    }
