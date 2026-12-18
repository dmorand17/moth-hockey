"""The Milkman's function tools.

The lookups are read-only calls to the app's /api/milkman/tools/<name> route,
authenticated with the signed pass from the dispatch metadata. The agent holds
no database key or app secret. The tool names and fields must match TOOL_NAMES /
ToolArgs in lib/milkman/tools.ts. A second group (show_page, mark_availability,
post_to_board, confirm_action, cancel_action) asks the person's open browser tab
to act over RPC (see rpc.py); the agent itself never writes.
"""

import logging
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, Literal, Protocol

import httpx
from livekit.agents import Agent, RunContext, ToolResult, function_tool
from pydantic import Field

from . import rpc

logger = logging.getLogger("milkman")

FAIL = "I couldn't look that up right now."

# Calls one tool and returns the text the LLM should relay.
ToolCaller = Callable[[str, dict[str, Any]], Awaitable[str]]
# Ends the session: (why, farewell to say first or None). See main.make_ender.
SessionEnder = Callable[[str, str | None], None]

TOOL_DEFS = (
    "next_game",
    "schedule",
    "standings",
    "stat_leaders",
    "player_stats",
    "team_roster",
    "last_result",
    "current_season",
)


class _ToolTarget(Protocol):
    tools_url: str
    tool_pass: str


async def call_tool(
    meta: _ToolTarget,
    tool: str,
    args: dict[str, Any],
    timeout: float = 8.0,
    client: httpx.AsyncClient | None = None,
) -> str:
    """Never raises: a failed lookup is a sentence the LLM can say."""
    try:
        async with client or httpx.AsyncClient() as http:
            res = await http.post(
                f"{meta.tools_url}/{tool}",
                json=args,
                headers={"authorization": f"Bearer {meta.tool_pass}"},
                timeout=timeout,
            )
        try:
            body = res.json()
        except ValueError:
            body = {}
        if not isinstance(body, dict):
            body = {}
        if body.get("ok") and isinstance(body.get("summary"), str) and body["summary"]:
            return body["summary"]
        if isinstance(body.get("ask"), str) and body["ask"]:
            return f"ASK: {body['ask']}"
        return body["error"] if isinstance(body.get("error"), str) else FAIL
    except Exception:
        logger.exception("tool %s failed", tool)
        return FAIL


Team = Annotated[
    str | None,
    Field(
        description='Team as spoken, for example "Giants" or "Blue". Null for the signed-in user\'s own team.'
    ),
]
Player = Annotated[
    str | None, Field(description="Player as spoken, first and/or last name. Null for the signed-in user.")
]
Season = Annotated[
    str | None,
    Field(description='Season name as spoken, for example "Fall 2025". Null for the current season.'),
]


class MilkmanAgent(Agent):
    def __init__(
        self,
        *,
        instructions: str,
        call: ToolCaller | None,
        browser: rpc.BrowserCall | None = None,
        gate: rpc.ConfirmGate | None = None,
        on_end: SessionEnder | None = None,
    ) -> None:
        super().__init__(instructions=instructions)
        self._call = call
        self._browser = browser
        self._gate = gate or rpc.ConfirmGate()
        self._on_end = on_end

    async def _run(self, tool: str, **args: Any) -> str:
        # Drop nulls so the route sees only what was said.
        return await self._call(tool, {k: v for k, v in args.items() if v is not None})

    @function_tool(name="next_game")
    async def next_game(self, ctx: RunContext, team: Team, player: Player) -> str:
        """When a team or player plays next. Null team and player means the signed-in user's own team."""
        return await self._run("next_game", team=team, player=player)

    @function_tool(name="schedule")
    async def schedule(
        self,
        ctx: RunContext,
        team: Team,
        player: Player,
        range: Annotated[
            str | None,
            Field(
                description='"today", "tomorrow", "this week", "next week", "this month", or null for the '
                "rest of the season."
            ),
        ],
    ) -> str:
        """Upcoming games for a team or player over a range."""
        return await self._run("schedule", team=team, player=player, range=range)

    @function_tool(name="standings")
    async def standings(self, ctx: RunContext, season: Season) -> str:
        """Team standings for a season."""
        return await self._run("standings", season=season)

    @function_tool(name="stat_leaders")
    async def stat_leaders(
        self,
        ctx: RunContext,
        stat: Annotated[
            Literal["goals", "assists", "points", "penalties"],
            Field(description='Penalty minutes also means "penalties".'),
        ],
        season: Season,
        limit: Annotated[int | None, Field(ge=1, le=10, description="How many leaders. Default 3.")],
    ) -> str:
        """Who leads the league in a stat."""
        return await self._run("stat_leaders", stat=stat, season=season, limit=limit)

    @function_tool(name="player_stats")
    async def player_stats(self, ctx: RunContext, player: Player, season: Season) -> str:
        """A player's goals, assists, points and penalties. Null player means the signed-in user."""
        return await self._run("player_stats", player=player, season=season)

    @function_tool(name="team_roster")
    async def team_roster(self, ctx: RunContext, team: Team, season: Season) -> str:
        """Who is on a team."""
        return await self._run("team_roster", team=team, season=season)

    @function_tool(name="last_result")
    async def last_result(self, ctx: RunContext, team: Team, player: Player) -> str:
        """The most recent final score for a team or player's team."""
        return await self._run("last_result", team=team, player=player)

    @function_tool(name="current_season")
    async def current_season(self, ctx: RunContext) -> str:
        """The name of the current season."""
        return await self._run("current_season")

    # Tools that act through the person's open browser tab (see rpc.py).

    def _tab(self) -> rpc.BrowserCall:
        if self._browser is not None:
            return self._browser

        async def unavailable(method: str, payload: dict[str, Any]) -> dict[str, Any]:
            return rpc.UNREACHABLE

        return unavailable

    @function_tool(name="show_page")
    async def show_page(
        self, ctx: RunContext, page: Literal["standings", "schedule", "stats", "board"]
    ) -> str:
        """Open a page in the person's browser tab. Use it when they ask to check, see, show, pull up, or
        open the standings, the schedule, stats, or the message board."""
        return await rpc.show_page(self._tab(), page)

    @function_tool(name="mark_availability")
    async def mark_availability(
        self,
        ctx: RunContext,
        status: Annotated[Literal["in", "out"], Field(description='"in" or "out", as they said it.')],
    ) -> str:
        """Start marking the signed-in person in or out of their next game (the one on their Account page,
        that the IN/OUT toggle acts on). It cannot change any later game. Only call it after you know
        whether they want in or out. It does NOT change anything yet: it returns a read-back to confirm."""
        return await rpc.mark_availability(self._tab(), self._gate, status)

    @function_tool(name="post_to_board")
    async def post_to_board(
        self,
        ctx: RunContext,
        message: Annotated[
            str,
            Field(
                description="The message, exactly as the person dictated it, with only punctuation tidied."
            ),
        ],
    ) -> str:
        """Start posting a message to the league message board as the signed-in person. Pass their words as
        dictated. It does NOT post yet: it returns the message to read back and confirm."""
        return await rpc.post_to_board(self._tab(), self._gate, message)

    @function_tool(name="confirm_action")
    async def confirm_action(self, ctx: RunContext) -> str:
        """Run the mark-in/out or board post that was just read back. Call it ONLY right after the person
        clearly said yes to that read-back, and never in the same turn as mark_availability or
        post_to_board."""
        return await rpc.confirm_action(self._tab(), self._gate)

    @function_tool(name="cancel_action")
    async def cancel_action(self, ctx: RunContext) -> str:
        """Drop the pending mark-out or board post when the person says no, cancel, or never mind."""
        return await rpc.cancel_action(self._tab(), self._gate)

    @function_tool(name="end_session")
    async def end_session(self, ctx: RunContext) -> ToolResult:
        """End the conversation. Call it when the person says goodbye or that they are done ("bye",
        "thanks, that's all", "that's it", "I'm good"). Say nothing yourself: a short goodbye is spoken
        for you."""
        if self._on_end:
            self._on_end("user said goodbye", "Catch you later.")
        # The goodbye above is the whole reply; the LLM must not add another.
        return ToolResult("Session ending.", reply_required=False)


class CheckInMilkmanAgent(MilkmanAgent):
    """The Milkman for admins and scorekeepers: adds pre-game check-in on the open check-in screen."""

    @function_tool(name="checkin_status")
    async def checkin_status(self, ctx: RunContext) -> str:
        """Read back the check-in list: how many are in per team, the goalies, and who isn't checked in.
        Use it for "who's in", "who are we missing", or "that's everyone"."""
        return await rpc.checkin_status(self._tab())

    @function_tool(name="checkin_set")
    async def checkin_set(
        self,
        ctx: RunContext,
        team: Annotated[
            str | None, Field(description='Team as spoken, for example "Blue". Null if not said.')
        ],
        player: Annotated[str, Field(description='The player as spoken, for example "twelve" or "Garvin".')],
        status: Annotated[Literal["in", "out"], Field(description='"in" or "out", as they said it.')],
    ) -> str:
        """Tick or untick a player on the check-in list, for "Blue twelve is out" or "Garvin's in". Not for
        the person themselves: for "I'm out" or "mark me out", use mark_availability."""
        return await rpc.checkin_set(self._tab(), team, player, status)

    @function_tool(name="checkin_add_sub")
    async def checkin_add_sub(
        self,
        ctx: RunContext,
        team: Annotated[
            str | None, Field(description="Team the sub plays for, as spoken. Null if not said.")
        ],
        player: Annotated[str, Field(description="The sub's name as spoken, first and last.")],
        position: Annotated[
            Literal["forward", "defense", "goalie"] | None,
            Field(description="Position the sub plays. Null if not said."),
        ],
    ) -> str:
        """Add someone already in the league to a team's check-in list as a sub, for "add sub Jordan Lee for
        Blue at forward". Pass every detail heard so far."""
        return await rpc.checkin_add_sub(self._tab(), team, player, position)
