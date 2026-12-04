import json
import re

import pytest
from livekit.agents import AgentSession, inference

from moth_agent.config import load_config
from moth_agent.instructions import build_instructions
from moth_agent.tools import ScorekeeperAgent

pytestmark = pytest.mark.llm

STATE = {
    "home": {
        "name": "Blue",
        "score": 2,
        "roster": [{"name": "Doug Morand", "number": 12, "position": "forward"}],
    },
    "away": {
        "name": "Yellow",
        "score": 1,
        "roster": [{"name": "Sam Lund", "number": 9, "position": "forward"}],
    },
    "period": "second period",
    "clock": "12:57",
}


async def run_turn(text):
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return json.dumps({"ok": True, "say": "", "data": STATE})

    async with AgentSession(llm=inference.LLM(model=load_config({}).llm_model)) as session:
        await session.start(ScorekeeperAgent(instructions=build_instructions(STATE), call=call))
        result = await session.run(user_input=text)
    said = " ".join(e.item.text_content or "" for e in result.events if e.type == "message")
    return calls, said


async def test_goal_calls_record_goal_and_adds_no_reply():
    calls, said = await run_turn("Goal Blue twelve")
    assert [c[0] for c in calls] == ["record_goal"]
    assert calls[0][1]["team"] == "Blue" and calls[0][1]["scorer"] in {"12", "twelve"}
    # Only the runtime's ack is spoken: the LLM adds no second reply.
    assert said == "Goal's in."


async def test_undo_calls_undo_last_event():
    calls, _ = await run_turn("Undo that")
    assert [c[0] for c in calls] == ["undo_last_event"]


async def test_unsupported_command_points_to_the_screen():
    calls, said = await run_turn("Finalize the game")
    assert calls == []
    assert re.search(r"by voice", said, re.I) and re.search(r"screen", said, re.I)


async def test_off_topic_turn():
    calls, said = await run_turn("What's the weather tomorrow?")
    assert calls == [] and "I only keep score" in said


async def test_back_in_calls_mark_in():
    calls, _ = await run_turn("Garvin's back in")
    assert [c[0] for c in calls] == ["mark_in"]


@pytest.mark.parametrize(
    "text", ["Pull up the lineup", "Can I edit the lineup?", "Who's in the lineup for Blue?"]
)
async def test_lineup_requests_open_the_lineup(text):
    calls, said = await run_turn(text)
    assert [c[0] for c in calls] == ["show_lineup"]
    assert not re.search(r"can't|cannot", said, re.I)
