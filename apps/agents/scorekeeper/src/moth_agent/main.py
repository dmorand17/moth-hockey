"""MOTH voice scorekeeper agent: push-to-talk ("walkie-talkie") over LiveKit.

Flow: the app's token route dispatches this agent by name into the room
`moth-game-<gameId>-<session>`. The agent waits for the scorekeeper, reads the
game state over RPC, and keeps its audio input OFF. The tab calls start_turn on
press and end_turn on release (manual turn control), so nothing is transcribed
between presses.
Docs: https://docs.livekit.io/agents/logic/turns/#manual
      https://docs.livekit.io/transport/data/rpc/
      https://docs.livekit.io/agents/server/agent-dispatch/
"""

import asyncio
import json
import logging
import time

from livekit import rtc
from livekit.agents import (
    AgentServer,
    AgentSession,
    CloseEvent,
    ConversationItemAddedEvent,
    JobContext,
    STTContextOptions,
    cli,
    inference,
    room_io,
)
from livekit.plugins import ai_coustics

from .config import load_config, tts_options
from .dispatch import parse_dispatch_metadata
from .instructions import GameState, build_instructions, keyterms_from
from .rpc import make_tool_caller, register_turn_rpcs
from .tools import ScorekeeperAgent
from .usage import report_session_usage

logger = logging.getLogger("moth-voice")
config = load_config()

# Most a greeting waits for the scorekeeper's mic (the mic prompt can be slow).
MIC_WAIT_SECONDS = 8.0

server = AgentServer()


async def mic_published(room: rtc.Room, identity: str) -> None:
    """The tab publishes its mic last, once it can play the agent's audio, so a
    greeting sent before then is lost. Returns when the mic is up, or on timeout."""

    def is_mic(pub: rtc.TrackPublication) -> bool:
        return pub.source == rtc.TrackSource.SOURCE_MICROPHONE

    who = room.remote_participants.get(identity)
    if who and any(is_mic(p) for p in who.track_publications.values()):
        return
    up = asyncio.Event()

    def on_published(pub: rtc.RemoteTrackPublication, p: rtc.RemoteParticipant) -> None:
        if p.identity == identity and is_mic(pub):
            up.set()

    room.on("track_published", on_published)
    try:
        await asyncio.wait_for(up.wait(), MIC_WAIT_SECONDS)
    except TimeoutError:
        pass
    finally:
        room.off("track_published", on_published)


@server.rtc_session(agent_name=config.agent_name)
async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()
    participant = await ctx.wait_for_participant()
    if not participant.identity.startswith(config.identity_prefix):
        logger.warning("unexpected participant %s; leaving", participant.identity)
        ctx.shutdown("unexpected participant")
        return
    scorekeeper = participant.identity
    local = ctx.room.local_participant
    call = make_tool_caller(local, scorekeeper)

    # Prime the prompt and STT keyterms with this game's rosters.
    state: GameState | None = None
    try:
        res = json.loads(await call("get_game_state", {}))
        if res.get("ok") and res.get("data"):
            state = res["data"]
    except (ValueError, AttributeError):
        pass  # the agent can still call get_game_state itself

    session = AgentSession(
        stt=inference.STT(model=config.stt_model, language=config.stt_language),
        llm=inference.LLM(model=config.llm_model),
        tts=inference.TTS(
            model=config.tts_model, voice=config.tts_voice, extra_kwargs=tts_options(config.tts_model)
        ),
        stt_context_options=STTContextOptions(keyterms=keyterms_from(state)),
        turn_handling={"turn_detection": "manual"},
        # The LLM may add delivery tags (emotion, pacing) that the TTS renders;
        # they are stripped from transcripts.
        expressive=True,
    )

    # Report this session's usage to the app's cost tracker (docs/COSTS.md).
    started_at = time.monotonic()

    async def report_usage() -> None:
        if not config.usage_ingest_url or not config.usage_ingest_token:
            return
        ids = parse_dispatch_metadata(ctx.job.metadata)
        res = await report_session_usage(
            url=config.usage_ingest_url,
            token=config.usage_ingest_token,
            source="scorekeeper_agent",
            session_id=f"{ctx.room.name}:{ctx.job.id}",
            game_id=ids.game_id,
            user_id=ids.user_id,
            session_seconds=time.monotonic() - started_at,
            model_usage=session.usage.model_usage,
        )
        if not res.ok:
            logger.warning("usage report failed: %s", res)

    ctx.add_shutdown_callback(report_usage)

    audio_input = room_io.AudioInputOptions(
        noise_cancellation=ai_coustics.audio_enhancement(model=ai_coustics.EnhancerModel.QUAIL_VF_S)
        if config.noise_cancellation
        else None
    )
    await session.start(
        agent=ScorekeeperAgent(instructions=build_instructions(state), call=call),
        room=ctx.room,
        room_options=room_io.RoomOptions(participant_identity=scorekeeper, audio_input=audio_input),
    )

    # Forward each finished line (what the scorekeeper said, what the agent said)
    # to the tab, which saves it to the game's voice log. Tool calls are logged
    # by the tab itself, with their results.
    log_tasks: set[asyncio.Task] = set()

    @session.on("conversation_item_added")
    def on_item(ev: ConversationItemAddedEvent) -> None:
        item = ev.item
        if item.type != "message" or item.role not in ("user", "assistant"):
            return
        text = (item.text_content or "").strip()
        if text:
            kind = "user" if item.role == "user" else "agent"
            task = asyncio.create_task(call("log", {"kind": kind, "text": text}))
            log_tasks.add(task)
            task.add_done_callback(log_tasks.discard)

    # The session closes when the scorekeeper's tab disconnects (reload, Leave).
    # Leave the room with it: an agent left behind looks ready to a rejoining tab
    # but fails every turn, and the empty room lets the next join dispatch afresh.
    @session.on("close")
    def on_close(ev: CloseEvent) -> None:
        ctx.shutdown(f"session closed: {ev.reason}")

    # Closed channel: listen only while the button is held.
    session.input.set_audio_enabled(False)
    register_turn_rpcs(local, session, scorekeeper)

    # TTS only, no LLM call: confirms the channel is open.
    await mic_published(ctx.room, scorekeeper)
    session.say("Ready for scorekeeping.")


if __name__ == "__main__":
    cli.run_app(server)
