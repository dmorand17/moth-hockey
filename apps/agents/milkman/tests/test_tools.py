import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
from livekit.agents.llm.utils import build_strict_openai_schema

from milkman.tools import TOOL_DEFS, CheckInMilkmanAgent, MilkmanAgent, call_tool

META = SimpleNamespace(tools_url="https://site.test/api/milkman/tools", tool_pass="pass123")
APP_TOOLS = Path(__file__).resolve().parents[3] / "web/lib/milkman/tools.ts"
FAIL = "I couldn't look that up right now."


def client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def reply(body, status=200):
    return client(lambda req: httpx.Response(status, json=body))


async def test_call_tool_posts_args_with_the_bearer_pass_and_returns_the_summary():
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(200, json={"ok": True, "summary": "Giants play tomorrow at 8."})

    out = await call_tool(META, "next_game", {"team": "giants"}, 1.0, client(handler))
    assert out == "Giants play tomorrow at 8."
    assert str(seen[0].url) == "https://site.test/api/milkman/tools/next_game"
    assert seen[0].headers["authorization"] == "Bearer pass123"
    assert json.loads(seen[0].content) == {"team": "giants"}


async def test_call_tool_relays_clarifying_questions_and_errors():
    assert (
        await call_tool(META, "next_game", {}, 1.0, reply({"ok": False, "ask": "Which team?"}))
        == "ASK: Which team?"
    )
    assert (
        await call_tool(META, "x", {}, 1.0, reply({"ok": False, "error": "Unauthorized."}, 401))
        == "Unauthorized."
    )


async def test_call_tool_survives_network_failures_timeouts_and_html():
    def boom(req):
        raise httpx.ConnectError("down")

    def slow(req):
        raise httpx.ReadTimeout("slow")

    html = client(lambda req: httpx.Response(500, text="<html>oops</html>"))
    assert await call_tool(META, "standings", {}, 1.0, client(boom)) == FAIL
    assert await call_tool(META, "standings", {}, 1.0, client(slow)) == FAIL
    assert await call_tool(META, "standings", {}, 1.0, html) == FAIL


def test_tool_names_match_the_apps_tool_names():
    block = re.search(r"TOOL_NAMES = \[([^\]]+)\]", APP_TOOLS.read_text()).group(1)
    names = sorted(re.findall(r'"([a-z_]+)"', block))
    assert sorted(TOOL_DEFS) == names
    agent = MilkmanAgent(instructions="", call=None)
    # The lookups match the app's read-only tools; the rest act through the browser tab (rpc.py).
    assert sorted(t.info.name for t in agent.tools) == sorted(
        [
            *names,
            "show_page",
            "mark_availability",
            "post_to_board",
            "confirm_action",
            "cancel_action",
            "end_session",
        ]
    )


def test_schemas_keep_the_typescript_limits():
    agent = MilkmanAgent(instructions="", call=None)
    tool = next(t for t in agent.tools if t.info.name == "stat_leaders")
    props = build_strict_openai_schema(tool)["function"]["parameters"]["properties"]
    assert '"penalties"' in json.dumps(props["stat"]) and '"goals"' in json.dumps(props["stat"])
    limit = json.dumps(props["limit"])
    assert '"minimum": 1' in limit and '"maximum": 10' in limit


async def test_tools_drop_unsaid_args():
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return "ok"

    agent = MilkmanAgent(instructions="", call=call)
    assert await agent.next_game(SimpleNamespace(), team="Giants", player=None) == "ok"
    assert calls == [("next_game", {"team": "Giants"})]


async def test_end_session_says_goodbye_once_and_skips_an_llm_reply():
    ends = []
    agent = MilkmanAgent(
        instructions="", call=None, on_end=lambda why, farewell: ends.append((why, farewell))
    )
    result = await agent.end_session(SimpleNamespace())
    assert ends == [("user said goodbye", "Catch you later.")]
    # The farewell is spoken by on_end; the LLM must not add a second reply.
    assert result.reply_required is False


async def test_end_session_without_a_handler_is_harmless():
    agent = MilkmanAgent(instructions="", call=None)
    assert (await agent.end_session(SimpleNamespace())).reply_required is False


def test_only_the_scorekeeper_agent_has_check_in_tools():
    check_in = {"checkin_status", "checkin_set", "checkin_add_sub"}
    plain = {t.info.name for t in MilkmanAgent(instructions="", call=None).tools}
    scorer = {t.info.name for t in CheckInMilkmanAgent(instructions="", call=None).tools}
    assert not plain & check_in
    assert scorer == plain | check_in
