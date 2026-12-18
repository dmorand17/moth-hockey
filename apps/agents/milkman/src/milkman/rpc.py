"""The agent's side of the bridge into the person's open browser tab.

lib/milkman/rpc.ts in the app owns the contract. The agent can ask the tab to
open a page, or to prepare a write; the tab runs the write as the signed-in
user. The agent never writes anything itself.
Docs: https://docs.livekit.io/transport/data/rpc/
"""

import json
import logging
import re
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

logger = logging.getLogger("milkman")

MILKMAN_RPC = {
    "navigate": "milkman.navigate",
    "availabilityPrepare": "milkman.availability.prepare",
    "boardPrepare": "milkman.board.prepare",
    "confirm": "milkman.confirm",
    "cancel": "milkman.cancel",
    "checkinRead": "milkman.checkin.read",
    "checkinSet": "milkman.checkin.set",
    "checkinAddSub": "milkman.checkin.addSub",
}

UNREACHABLE = {"ok": False, "error": "I couldn't reach your browser tab. Is it still open?"}

# Calls one RPC method on the person's tab and returns its parsed reply:
# {"ok": True, "say": str, "pendingId"?: str} | {"ok": False, "ask": str} | {"ok": False, "error": str}
BrowserCall = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]


class _Rpcer(Protocol):
    async def perform_rpc(
        self, *, destination_identity: str, method: str, payload: str, response_timeout: float | None = None
    ) -> str: ...


def make_browser_call(local: _Rpcer, identity: str, timeout: float = 15.0) -> BrowserCall:
    async def call(method: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            raw = await local.perform_rpc(
                destination_identity=identity,
                method=method,
                payload=json.dumps(payload),
                response_timeout=timeout,
            )
            reply = json.loads(raw)
            if isinstance(reply, dict) and isinstance(reply.get("ok"), bool):
                return reply
            return UNREACHABLE
        except Exception:
            logger.exception("rpc %s failed", method)
            return UNREACHABLE

    return call


_YES = re.compile(
    r"^(?:(?:yes|yeah|yep|yup|sure|ok|okay|correct|confirm|confirmed|affirmative|absolutely|definitely|"
    r"please|do it|go ahead|go for it|post it|send it|that's right|that is right|sounds good|"
    r"mark me in|mark me out|mark it)\b[\s,.!]*)+$"
)


def is_affirmative(text: str) -> bool:
    """True only when the whole utterance is a short yes. "Yes but change it" is not a yes."""
    t = re.sub(r"\s+", " ", re.sub(r"[^a-z' ,.!]", " ", text.lower())).strip()
    if not t or len(t.split(" ")) > 6:
        return False
    return bool(_YES.match(t))


class ConfirmGate:
    """Code-level guard for writes.

    The model cannot confirm a prepared write by itself: after arm(), the NEXT
    final thing the person says must be a clear yes, heard by speech-to-text,
    before take_confirmed() hands back the id. Any other reply disarms it, so a
    changed mind or an edit needs a new prepare.
    """

    def __init__(self) -> None:
        self._armed: str | None = None
        self._yes = False

    def arm(self, pending_id: str) -> None:
        self._armed, self._yes = pending_id, False

    def clear(self) -> None:
        self._armed, self._yes = None, False

    def on_user_transcript(self, text: str) -> None:
        """Feed every FINAL user transcript made after the read-back."""
        if self._armed is None or self._yes:
            return
        if is_affirmative(text):
            self._yes = True
        else:
            self.clear()

    def take_confirmed(self) -> str | None:
        """The pending id once the person has said yes. Single use."""
        if self._armed is None or not self._yes:
            return None
        pending_id = self._armed
        self.clear()
        return pending_id


def spoken(reply: dict[str, Any]) -> str:
    if reply.get("ok"):
        return str(reply.get("say", ""))
    if reply.get("ask"):
        return f"ASK: {reply['ask']}"
    return str(reply.get("error") or "Something went wrong.")


NOT_CONFIRMED = (
    "NOT CONFIRMED: nothing was done. Ask the person to say yes to the read-back, "
    "or start over if they changed it."
)


async def show_page(browser: BrowserCall, page: str) -> str:
    return spoken(await browser(MILKMAN_RPC["navigate"], {"page": page}))


async def mark_availability(browser: BrowserCall, gate: ConfirmGate, status: str) -> str:
    """Only the next game: the tab picks it (the Account page's IN/OUT game)."""
    gate.clear()
    reply = await browser(MILKMAN_RPC["availabilityPrepare"], {"status": status})
    if reply.get("ok") and reply.get("pendingId"):
        gate.arm(reply["pendingId"])
        return (
            f"CONFIRM: {reply.get('say', '')} Say that back in one short sentence, ask if they want you to "
            "go ahead, then stop and wait for their answer."
        )
    return spoken(reply)


async def post_to_board(browser: BrowserCall, gate: ConfirmGate, message: str) -> str:
    gate.clear()
    reply = await browser(MILKMAN_RPC["boardPrepare"], {"body": message})
    if reply.get("ok") and reply.get("pendingId"):
        gate.arm(reply["pendingId"])
        return (
            f'CONFIRM: The post says: "{reply.get("say", "")}". Read it back word for word, ask if they want '
            "it posted, then stop and wait for their answer."
        )
    return spoken(reply)


async def confirm_action(browser: BrowserCall, gate: ConfirmGate) -> str:
    pending_id = gate.take_confirmed()
    if not pending_id:
        return NOT_CONFIRMED
    return spoken(await browser(MILKMAN_RPC["confirm"], {"pendingId": pending_id}))


async def cancel_action(browser: BrowserCall, gate: ConfirmGate) -> str:
    gate.clear()
    return spoken(await browser(MILKMAN_RPC["cancel"], {}))


# Pre-game check-in: the tab changes its own unsaved list (nothing is saved until
# the scorekeeper taps Start game), so there is no spoken-yes gate here.


async def checkin_status(browser: BrowserCall) -> str:
    return spoken(await browser(MILKMAN_RPC["checkinRead"], {}))


async def checkin_set(browser: BrowserCall, team: str | None, player: str, status: str) -> str:
    return spoken(
        await browser(MILKMAN_RPC["checkinSet"], {"team": team, "player": player, "status": status})
    )


async def checkin_add_sub(browser: BrowserCall, team: str | None, player: str, position: str | None) -> str:
    return spoken(
        await browser(MILKMAN_RPC["checkinAddSub"], {"team": team, "player": player, "position": position})
    )
