"""The scorekeeper agent and its function tools.

Each tool is a thin RPC to the scorekeeper's browser tab, which resolves names
in code and runs the existing MOTH server action under the scorekeeper's own
session (see lib/voice/commands.ts in the app). Tool names must match
VOICE_TOOLS in lib/voice/protocol.ts.

After a write we speak a short ack (or the clarify/error text) with
session.say and return ToolResult(reply_required=False), so the LLM does not
generate a second reply. The scorekeeper screen shows the details.
"""

import json
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, Literal

from livekit.agents import Agent, RunContext, StopResponse, ToolResult, function_tool
from livekit.agents.llm import ChatContext, ChatMessage
from pydantic import Field

RPC_PREFIX = "moth."

# Calls one tool on the scorekeeper tab and returns its JSON result string.
ToolCaller = Callable[[str, dict[str, Any]], Awaitable[str]]

# One short call per successful write. Clarifications and failures speak more.
WRITE_ACK: dict[str, str] = {
    "record_goal": "Goal's in.",
    "record_penalty": "Penalty's in.",
    "start_period": "Puck's dropped.",
    "resume_clock": "Clock's running.",
    "pause_clock": "Clock's stopped.",
    "set_clock": "Clock's set.",
    "advance_period": "End of the period.",
    "undo_last_event": "Scratched that.",
    "mark_out": "Marked out.",
    "add_sub": "Sub's in.",
    "mark_in": "Back in.",
    "show_lineup": "Here's the lineup.",
}


def reply_from_tool(raw: str, ack: str | None, say: Callable[[str], object] | None) -> str | ToolResult:
    """Turn a tab RPC result into a spoken reply, skipping the LLM when we can."""
    try:
        parsed = json.loads(raw)
    except ValueError:
        return raw
    if not isinstance(parsed, dict):
        return raw
    if parsed.get("ok") and ack:
        if say:
            say(ack)
        return ToolResult(raw, reply_required=False)
    more = parsed.get("ask") if isinstance(parsed.get("ask"), str) else parsed.get("error")
    if isinstance(more, str):
        if say:
            say(more)
        return ToolResult(raw, reply_required=False)
    return raw


def _say(ctx: RunContext) -> Callable[[str], object] | None:
    session = getattr(ctx, "session", None)
    return session.say if session is not None else None


def _desc(text: str) -> Any:
    return Field(description=text)


class ScorekeeperAgent(Agent):
    def __init__(self, *, instructions: str, call: ToolCaller) -> None:
        super().__init__(instructions=instructions)
        self._call = call

    async def on_user_turn_completed(self, turn_ctx: ChatContext, new_message: ChatMessage) -> None:
        # A push-to-talk press with no speech must not reach the LLM: it can
        # invent an event from the prompt's examples.
        if not (new_message.text_content or "").strip():
            raise StopResponse()

    async def _write(self, ctx: RunContext, tool: str, args: dict[str, Any]) -> str | ToolResult:
        return reply_from_tool(await self._call(tool, args), WRITE_ACK[tool], _say(ctx))

    @function_tool(name="get_game_state")
    async def get_game_state(self, ctx: RunContext) -> str:
        """Read the current score, period, clock, rosters with jersey numbers, and the last few events. \
Read-only. Use it to answer questions or when you are unsure who is playing."""
        return await self._call("get_game_state", {})

    @function_tool(name="record_goal")
    async def record_goal(
        self,
        ctx: RunContext,
        team: Annotated[
            str | None, _desc('Scoring team as spoken, usually a color like "Blue". Null if not said.')
        ],
        scorer: Annotated[
            str | None,
            _desc('The goal scorer as spoken, for example "12" or "Morand". Null if not said yet.'),
        ],
        assists: Annotated[
            list[str] | None,
            Field(
                max_length=2,
                description=(
                    "Up to two assisting players as spoken, first assist first. Empty list if the "
                    'scorekeeper said there were none ("no", "unassisted"). Null if assists were not '
                    "mentioned yet."
                ),
            ),
        ],
    ) -> str | ToolResult:
        """Record a goal. Pass players exactly as spoken: a jersey number ("12"), a name ("Garvin"), or \
both. The app resolves them against the game roster and stamps the period and clock."""
        return await self._write(ctx, "record_goal", {"team": team, "scorer": scorer, "assists": assists})

    @function_tool(name="record_penalty")
    async def record_penalty(
        self,
        ctx: RunContext,
        team: Annotated[str | None, _desc("Team that committed the penalty, as spoken. Null if not said.")],
        offender: Annotated[
            str | None, _desc("Player who committed the penalty, as spoken. Null if not said yet.")
        ],
        penalty: Annotated[
            str | None,
            _desc('The infraction as spoken, for example "tripping" or "high stick". Null if not said yet.'),
        ],
        shot_taker: Annotated[
            str | None, _desc("Player on the other team who took the penalty shot. Null if not said yet.")
        ],
        shot_result: Annotated[
            Literal["goal", "saved"] | None,
            _desc('Whether the penalty shot scored ("goal") or was stopped ("saved"). Null if not said yet.'),
        ],
    ) -> str | ToolResult:
        """Record a penalty and its penalty shot. In this league every penalty gives the other team a \
penalty shot, taken by the player who drew the penalty. Pass every detail heard so far, including details \
from earlier turns about the same penalty."""
        return await self._write(
            ctx,
            "record_penalty",
            {
                "team": team,
                "offender": offender,
                "penalty": penalty,
                "shot_taker": shot_taker,
                "shot_result": shot_result,
            },
        )

    @function_tool(name="start_period")
    async def start_period(self, ctx: RunContext) -> str | ToolResult:
        """Puck drop: start the game clock for the current period."""
        return await self._write(ctx, "start_period", {})

    @function_tool(name="advance_period")
    async def advance_period(self, ctx: RunContext) -> str | ToolResult:
        """End the current period and move to the next one (first, second, third, overtime). The new \
period starts with the clock stopped."""
        return await self._write(ctx, "advance_period", {})

    @function_tool(name="pause_clock")
    async def pause_clock(self, ctx: RunContext) -> str | ToolResult:
        """Stop the game clock (whistle)."""
        return await self._write(ctx, "pause_clock", {})

    @function_tool(name="resume_clock")
    async def resume_clock(self, ctx: RunContext) -> str | ToolResult:
        """Restart the stopped game clock."""
        return await self._write(ctx, "resume_clock", {})

    @function_tool(name="set_clock")
    async def set_clock(
        self,
        ctx: RunContext,
        clock: Annotated[
            str,
            _desc(
                'Time remaining as M:SS, for example "10:02" for "ten oh two" or "ten minutes two seconds".'
            ),
        ],
    ) -> str | ToolResult:
        """Set the game clock to a time, for "set the clock to", "update the time to", or "the clock \
should be". Does not start or stop it."""
        return await self._write(ctx, "set_clock", {"clock": clock})

    @function_tool(name="undo_last_event")
    async def undo_last_event(self, ctx: RunContext) -> str | ToolResult:
        """Delete the most recent goal or penalty, for "undo", "scratch that", or "delete that". Adjusts \
the score."""
        return await self._write(ctx, "undo_last_event", {})

    @function_tool(name="mark_out")
    async def mark_out(
        self,
        ctx: RunContext,
        team: Annotated[str | None, _desc("The player's team as spoken. Null if not said.")],
        player: Annotated[
            str | None, _desc('The player as spoken, for example "12" or "Garvin". Null if not said yet.')
        ],
    ) -> str | ToolResult:
        """Take a checked-in player out of this game's lineup, for "Blue twelve is out" or "mark Garvin \
out". Refused if they already have a goal, assist, or penalty."""
        return await self._write(ctx, "mark_out", {"team": team, "player": player})

    @function_tool(name="mark_in")
    async def mark_in(
        self,
        ctx: RunContext,
        team: Annotated[str | None, _desc("The player's team as spoken. Null if not said.")],
        player: Annotated[
            str | None, _desc('The player as spoken, for example "12" or "Garvin". Null if not said yet.')
        ],
    ) -> str | ToolResult:
        """Put a rostered player back into this game's lineup, for "Garvin's back in" or "Blue twelve is \
in". For someone not on the team's roster, use add_sub instead."""
        return await self._write(ctx, "mark_in", {"team": team, "player": player})

    @function_tool(name="show_lineup")
    async def show_lineup(self, ctx: RunContext) -> str | ToolResult:
        """Open the lineup sheet on the scorekeeper's screen. Use it for any lineup question or request \
that names no player change: "pull up the lineup", "show the lineup", "edit the lineup", "who's playing \
for Blue?"."""
        return await self._write(ctx, "show_lineup", {})

    @function_tool(name="add_sub")
    async def add_sub(
        self,
        ctx: RunContext,
        team: Annotated[str | None, _desc("Team the sub plays for, as spoken. Null if not said.")],
        player: Annotated[
            str | None, _desc("The sub's name as spoken, first and last. Null if not said yet.")
        ],
        position: Annotated[
            Literal["forward", "defense", "goalie"] | None,
            _desc("Position the sub plays. Null if not said yet."),
        ],
        new_player: Annotated[
            bool | None,
            _desc(
                "True only after the scorekeeper confirmed adding a brand-new player the app did not find."
            ),
        ],
    ) -> str | ToolResult:
        """Add a sub to a team's lineup for this game, for "add sub Jordan Lee for Blue at forward". \
Matches anyone already in the league; if the app says the name is new and the scorekeeper says yes, call \
again with new_player true. Pass every detail heard so far, including from earlier turns."""
        return await self._write(
            ctx, "add_sub", {"team": team, "player": player, "position": position, "new_player": new_player}
        )
