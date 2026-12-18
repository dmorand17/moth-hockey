"""The session log the tab shows admins: after each batch of tool calls the agent sends what it called,
with what arguments, and what came back, to the person's own tab on LOG_TOPIC (lib/milkman/log.ts).
The tab sees its own RPC calls and the transcripts already; lookups run here, so it can't see those."""

import json

LOG_TOPIC = "milkman.log"
_MAX = 400


def _cut(text: str) -> str:
    return text if len(text) <= _MAX else text[:_MAX] + "…"


def tool_log_message(calls: list[tuple[str, str, str, bool]]) -> str:
    """calls: (name, arguments JSON, output, is_error) per tool call in the batch."""
    return json.dumps(
        {
            "calls": [
                {"name": name, "args": _cut(args), "output": _cut(output), "error": error}
                for name, args, output, error in calls
            ]
        }
    )
