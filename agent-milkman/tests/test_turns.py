import pytest
from livekit.agents import AgentSession, inference

from milkman.config import load_config
from milkman.instructions import build_instructions
from milkman.tools import MilkmanAgent

pytestmark = pytest.mark.llm
CFG = load_config({})


async def run_turn(text):
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return "Giants play tomorrow at 8:20."

    async with AgentSession(
        llm=inference.LLM(model=CFG.llm_model),
        tts=inference.TTS(model=CFG.tts_model, voice=CFG.tts_voice),
        expressive=True,
    ) as session:
        await session.start(MilkmanAgent(instructions=build_instructions("Doug Morand"), call=call))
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
    assert "look" in said.lower()
