import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from livekit.agents import StopResponse, ToolResult
from livekit.agents.llm import ChatContext, ChatMessage
from livekit.agents.llm.utils import build_strict_openai_schema

from moth_agent.tools import RPC_PREFIX, WRITE_ACK, ScorekeeperAgent, reply_from_tool

PROTOCOL = Path(__file__).resolve().parents[3] / "web/lib/voice/protocol.ts"


async def no_call(tool, args):
    raise AssertionError("not called")


def schema(agent, name):
    tool = next(t for t in agent.tools if t.info.name == name)
    return build_strict_openai_schema(tool)["function"]


def test_ack_skips_the_llm_reply():
    said = []
    out = reply_from_tool('{"ok": true, "say": ""}', "Goal's in.", said.append)
    assert said == ["Goal's in."]
    assert isinstance(out, ToolResult) and out.reply_required is False


def test_ask_and_error_are_spoken():
    for raw, text in [
        ('{"ok": false, "ask": "Which team?"}', "Which team?"),
        ('{"ok": false, "error": "No game."}', "No game."),
    ]:
        said = []
        out = reply_from_tool(raw, "Goal's in.", said.append)
        assert said == [text] and isinstance(out, ToolResult) and out.reply_required is False


def test_ok_without_ack_and_non_json_go_to_the_llm():
    assert reply_from_tool('{"ok": true}', None, None) == '{"ok": true}'
    assert reply_from_tool("not json", "Goal's in.", None) == "not json"


def test_acks_match_the_typescript_table():
    assert WRITE_ACK["record_goal"] == "Goal's in."
    assert WRITE_ACK["undo_last_event"] == "Scratched that."
    assert WRITE_ACK["advance_period"] == "End of the period."
    assert RPC_PREFIX == "moth."


def test_tool_names_match_the_app():
    block = re.search(r"VOICE_TOOLS = \[(.*?)\]", PROTOCOL.read_text(), re.S).group(1)
    names = re.findall(r'"([a-z_]+)"', block)
    assert sorted(names) == sorted(t.info.name for t in ScorekeeperAgent(instructions="", call=no_call).tools)


def test_tool_schemas_keep_the_typescript_limits():
    agent = ScorekeeperAgent(instructions="", call=no_call)
    goal = schema(agent, "record_goal")["parameters"]["properties"]
    assists = goal["assists"]
    assert 2 in [assists.get("maxItems"), *(a.get("maxItems") for a in assists.get("anyOf", []))]
    penalty = json.dumps(schema(agent, "record_penalty"))
    assert '"goal"' in penalty and '"saved"' in penalty
    sub = json.dumps(schema(agent, "add_sub"))
    assert all(p in sub for p in ('"forward"', '"defense"', '"goalie"'))
    assert "M:SS" in json.dumps(schema(agent, "set_clock"))


async def test_a_write_tool_sends_the_spoken_args_and_says_the_ack():
    calls, said = [], []

    async def call(tool, args):
        calls.append((tool, args))
        return '{"ok": true}'

    agent = ScorekeeperAgent(instructions="", call=call)
    ctx = SimpleNamespace(session=SimpleNamespace(say=said.append))
    out = await agent.record_goal(ctx, team="Blue", scorer="12", assists=None)
    assert calls == [("record_goal", {"team": "Blue", "scorer": "12", "assists": None})]
    assert said == ["Goal's in."] and out.reply_required is False


async def test_get_game_state_returns_the_raw_result():
    async def call(tool, args):
        return '{"ok": true, "data": {"clock": "8:41"}}'

    agent = ScorekeeperAgent(instructions="", call=call)
    out = await agent.get_game_state(SimpleNamespace(session=None))
    assert json.loads(out)["data"]["clock"] == "8:41"


async def test_an_empty_turn_stops_before_the_llm():
    agent = ScorekeeperAgent(instructions="", call=no_call)
    with pytest.raises(StopResponse):
        await agent.on_user_turn_completed(ChatContext(), ChatMessage(role="user", content=["  "]))
    await agent.on_user_turn_completed(ChatContext(), ChatMessage(role="user", content=["Goal Blue"]))


async def test_mark_in_sends_team_and_player_and_says_back_in():
    calls, said = [], []

    async def call(tool, args):
        calls.append((tool, args))
        return '{"ok": true}'

    agent = ScorekeeperAgent(instructions="", call=call)
    ctx = SimpleNamespace(session=SimpleNamespace(say=said.append))
    out = await agent.mark_in(ctx, team="Blue", player="Garvin")
    assert calls == [("mark_in", {"team": "Blue", "player": "Garvin"})]
    assert said == ["Back in."] and out.reply_required is False
