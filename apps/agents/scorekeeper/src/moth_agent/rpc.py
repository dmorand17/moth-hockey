"""RPC wiring between the agent and the scorekeeper's tab.

Tools call the tab (`moth.<tool>`). The tab calls start_turn on press and
end_turn on release (manual turn control), so nothing is transcribed between
presses. Docs: https://docs.livekit.io/agents/logic/turns/#manual
"""

import json
import logging
from typing import Any

from .tools import RPC_PREFIX, ToolCaller

logger = logging.getLogger("moth-voice")

RPC_TIMEOUT_SECONDS = 10.0
NO_RESPONSE = json.dumps(
    {"ok": False, "error": "The scorekeeper screen did not respond. Nothing was recorded."}
)


def make_tool_caller(local: Any, scorekeeper: str, timeout: float = RPC_TIMEOUT_SECONDS) -> ToolCaller:
    async def call(tool: str, args: dict[str, Any]) -> str:
        try:
            return await local.perform_rpc(
                destination_identity=scorekeeper,
                method=f"{RPC_PREFIX}{tool}",
                payload=json.dumps(args),
                response_timeout=timeout,
            )
        except Exception:
            logger.exception("rpc %s failed", tool)
            return NO_RESPONSE

    return call


def register_turn_rpcs(local: Any, session: Any, scorekeeper: str) -> None:
    def guarded(action):
        async def handler(data: Any) -> str:
            if data.caller_identity != scorekeeper:
                return "denied"
            action()
            return "ok"

        return handler

    def start() -> None:
        session.interrupt()
        session.clear_user_turn()
        session.input.set_audio_enabled(True)

    def end() -> None:
        session.input.set_audio_enabled(False)
        session.commit_user_turn()

    def cancel() -> None:
        session.input.set_audio_enabled(False)
        session.clear_user_turn()

    local.register_rpc_method("start_turn", guarded(start))
    local.register_rpc_method("end_turn", guarded(end))
    local.register_rpc_method("cancel_turn", guarded(cancel))
