"""The Milkman's function tools.

Each one is a read-only call to the app's /api/milkman/tools/<name> route,
authenticated with the signed pass from the dispatch metadata. The agent holds
no database key or app secret. The tool names and fields must match TOOL_NAMES /
ToolArgs in lib/milkman/tools.ts.
"""

import logging
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, Literal, Protocol

import httpx
from livekit.agents import Agent, RunContext, function_tool
from pydantic import Field

logger = logging.getLogger("milkman")

FAIL = "I couldn't look that up right now."

# Calls one tool and returns the text the LLM should relay.
ToolCaller = Callable[[str, dict[str, Any]], Awaitable[str]]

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
    def __init__(self, *, instructions: str, call: ToolCaller | None) -> None:
        super().__init__(instructions=instructions)
        self._call = call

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
