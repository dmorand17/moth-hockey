"""Dispatch metadata from the app's token route: JSON `{gameId, userId}`
(app/api/voice/token/route.ts)."""

import json
import re
from dataclasses import dataclass

_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)


@dataclass(frozen=True)
class DispatchInfo:
    game_id: str | None
    user_id: str | None


def _uuid(value: object) -> str | None:
    return value if isinstance(value, str) and _UUID.match(value) else None


def parse_dispatch_metadata(metadata: str | None) -> DispatchInfo:
    """Never raises; a missing or malformed field becomes None."""
    try:
        raw = json.loads(metadata or "")
    except ValueError:
        raw = None
    obj = raw if isinstance(raw, dict) else {}
    return DispatchInfo(game_id=_uuid(obj.get("gameId")), user_id=_uuid(obj.get("userId")))
