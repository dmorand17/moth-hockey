"""The dispatch metadata the app's token route attaches (see MilkmanMetadata in
lib/milkman/config.ts in the app). Always comes from a signed-in user."""

import json
import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class MilkmanMetadata:
    user_id: str
    player_id: str | None
    player_name: str | None
    # Signed pass the data routes verify. Forwarded as a bearer token.
    tool_pass: str
    # Base URL of the app's read-only routes, e.g. https://site/api/milkman/tools
    tools_url: str
    # Allowlisted models for this session (see models.py). May be empty.
    models: dict[str, str] = field(default_factory=dict)
    # Admin or scorekeeper: offer pre-game check-in on the open check-in screen.
    can_score: bool = False


def parse_metadata(raw: str | None) -> MilkmanMetadata | None:
    """Never raises; anything malformed is None."""
    try:
        m = json.loads(raw or "")
    except ValueError:
        return None
    if not isinstance(m, dict):
        return None
    user_id, tool_pass, tools_url = m.get("userId"), m.get("toolPass"), m.get("toolsUrl")
    if not all(isinstance(v, str) for v in (user_id, tool_pass, tools_url)):
        return None
    if not re.match(r"^https?://", tools_url):
        return None

    def opt(key: str) -> str | None:
        v = m.get(key)
        return v if isinstance(v, str) else None

    models_raw = m.get("models")
    models = models_raw if isinstance(models_raw, dict) else {}

    return MilkmanMetadata(
        user_id=user_id,
        player_id=opt("playerId"),
        player_name=opt("playerName"),
        tool_pass=tool_pass,
        tools_url=tools_url.rstrip("/"),
        models=models,
        can_score=m.get("canScore") is True,
    )
