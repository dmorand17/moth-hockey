"""The Milkman: a short voice session for signed-in MOTH members: league Q&A, opening pages,
and (with a spoken yes) marking out and posting, via RPC into their open tab.

Flow: the app's token route (signed-in users only) dispatches this agent by
name into a fresh room `milkman-<uuid>` with metadata carrying the user's id,
linked player id and a signed tool pass. The agent greets, then listens with
speech-to-text turn detection and answers using read-only tools that call the
app's /api/milkman/tools routes, plus tools that ask the person's open tab to navigate
or to run their own actions after confirmation (rpc.py). It leaves after IDLE seconds of quiet or MAX
seconds in total, so a forgotten tab can't run up minutes, and when the person says bye (end_session).
Docs: https://docs.livekit.io/agents/server/agent-dispatch/
      https://docs.livekit.io/agents/logic/turns/
"""

import asyncio
import logging
import time
from collections.abc import Callable

from livekit import rtc
from livekit.agents import (
    AgentServer,
    AgentSession,
    AgentStateChangedEvent,
    CloseEvent,
    FunctionToolsExecutedEvent,
    JobContext,
    UserInputTranscribedEvent,
    UserStateChangedEvent,
    cli,
    inference,
    llm,
    room_io,
)

from .config import load_config
from .debuglog import LOG_TOPIC, tool_log_message
from .instructions import build_instructions, greeting
from .metadata import parse_metadata
from .models import env_defaults, fallbacks, resolve_models, tts_options
from .rpc import ConfirmGate, make_browser_call
from .tools import CheckInMilkmanAgent, MilkmanAgent, call_tool
from .usage import report_session_usage

logger = logging.getLogger("milkman")
config = load_config()

# Time for the farewell to play before the agent leaves.
FAREWELL_GRACE_SECONDS = 2.5
# The end reason, set on the agent's participant so the tab can say why the call ended
# (END_ATTRIBUTE in lib/milkman/ended.ts).
END_ATTRIBUTE = "milkman.end"

server = AgentServer()


def make_ender(
    session: AgentSession,
    shutdown: Callable[[str], None],
    call_later: Callable[..., object],
    announce: Callable[[str], None] = lambda why: None,
) -> Callable[[str, str | None], None]:
    """Ends the job once: announces why, says the farewell if the session can still
    speak, then shuts down after a grace period. Shutdown is scheduled first, so a
    closed session (say() raises) cannot keep the job alive."""
    ended = False

    def end(why: str, farewell: str | None) -> None:
        nonlocal ended
        if ended:
            return
        ended = True
        announce(why)
        call_later(FAREWELL_GRACE_SECONDS if farewell else 0, shutdown, why)
        if farewell:
            try:
                session.say(farewell, allow_interruptions=False)
            except RuntimeError:
                logger.info("session already closed; leaving without a farewell")

    return end


@server.rtc_session(agent_name=config.agent_name)
async def entrypoint(ctx: JobContext) -> None:
    meta = parse_metadata(ctx.job.metadata)
    if not meta:
        # Only the app's token route can dispatch us with valid metadata.
        logger.warning("missing or invalid dispatch metadata; leaving")
        ctx.shutdown("invalid metadata")
        return

    await ctx.connect()
    participant = await ctx.wait_for_participant()

    models = resolve_models(meta.models, config)
    # Admins type model ids freely on /admin/settings; if one fails, fall back to the env defaults.
    backup = fallbacks(models, env_defaults(config))
    stt_kw = {"fallback": backup["stt"]} if backup["stt"] else {}
    tts_kw = {"fallback": backup["tts"]} if backup["tts"] else {}
    main_llm = inference.LLM(model=models.llm)
    session = AgentSession(
        stt=inference.STT(model=models.stt, language=models.stt_language, **stt_kw),
        llm=llm.FallbackAdapter([main_llm, inference.LLM(model=backup["llm"])])
        if backup["llm"]
        else main_llm,
        tts=inference.TTS(
            model=models.tts,
            voice=models.tts_voice,
            extra_kwargs=tts_options(models.tts),
            **tts_kw,
        ),
        turn_handling={"turn_detection": "stt"},
        # The LLM may add delivery tags (emotion, pacing) that the TTS renders;
        # they are stripped from transcripts.
        expressive=True,
    )

    # Report this session's usage to the app's cost tracker (docs/COSTS.md).
    started_at = time.monotonic()

    async def report_usage() -> None:
        if not config.usage_ingest_url or not config.usage_ingest_token:
            return
        res = await report_session_usage(
            url=config.usage_ingest_url,
            token=config.usage_ingest_token,
            source="milkman",
            session_id=f"{ctx.room.name}:{ctx.job.id}",
            game_id=None,
            user_id=meta.user_id,
            session_seconds=time.monotonic() - started_at,
            model_usage=session.usage.model_usage,
        )
        if not res.ok:
            logger.warning("usage report failed: %s", res)

    ctx.add_shutdown_callback(report_usage)

    async def call(tool: str, args: dict) -> str:
        return await call_tool(meta, tool, args, config.tool_timeout)

    # Writes go through the person's own browser tab, and only after a spoken yes
    # that this gate heard from speech-to-text (see rpc.py).
    gate = ConfirmGate()

    @session.on("user_input_transcribed")
    def on_transcript(ev: UserInputTranscribedEvent) -> None:
        if ev.is_final:
            gate.on_user_transcript(ev.transcript)

    # The session log in the tab (admins see it): what each tool was called with and returned.
    log_sends: set[asyncio.Task] = set()

    @session.on("function_tools_executed")
    def on_tools(ev: FunctionToolsExecutedEvent) -> None:
        msg = tool_log_message([(c.name, c.arguments, o.output, o.is_error) for c, o in ev.zipped()])
        task = asyncio.create_task(
            ctx.room.local_participant.send_text(
                msg, topic=LOG_TOPIC, destination_identities=[participant.identity]
            )
        )
        log_sends.add(task)
        task.add_done_callback(log_sends.discard)

    await session.start(
        # Admins and scorekeepers also get pre-game check-in.
        agent=(CheckInMilkmanAgent if meta.can_score else MilkmanAgent)(
            instructions=build_instructions(
                meta.player_name, persona=config.persona_name, can_score=meta.can_score
            ),
            call=call,
            browser=make_browser_call(ctx.room.local_participant, participant.identity),
            gate=gate,
            # Bound below once the timers exist; the tool only runs after the session starts.
            on_end=lambda why, farewell: end(why, farewell),
        ),
        room=ctx.room,
        room_options=room_io.RoomOptions(participant_identity=participant.identity),
    )

    # Cost controls: idle timeout (reset by anyone talking) and a hard cap.
    loop = asyncio.get_running_loop()
    idle: asyncio.TimerHandle | None = None
    end_tasks: set[asyncio.Task] = set()

    def announce(why: str) -> None:
        task = asyncio.ensure_future(ctx.room.local_participant.set_attributes({END_ATTRIBUTE: why}))
        end_tasks.add(task)
        task.add_done_callback(end_tasks.discard)

    finish = make_ender(session, ctx.shutdown, loop.call_later, announce)

    def end(why: str, farewell: str | None) -> None:
        if idle:
            idle.cancel()
        cap.cancel()
        finish(why, farewell)

    def bump() -> None:
        nonlocal idle
        if idle:
            idle.cancel()
        idle = loop.call_later(config.idle_seconds, end, "idle", "Okay, catch you later.")

    cap = loop.call_later(config.max_seconds, end, "max duration", "That's my time. Tap me again anytime.")

    @session.on("user_state_changed")
    def on_user_state(ev: UserStateChangedEvent) -> None:
        if ev.new_state == "speaking":
            bump()

    @session.on("agent_state_changed")
    def on_agent_state(ev: AgentStateChangedEvent) -> None:
        if ev.new_state in ("speaking", "thinking"):
            bump()

    # The session can also close on its own (a provider error, or the user left
    # before the handler below was registered). Leave with it.
    @session.on("close")
    def on_close(ev: CloseEvent) -> None:
        end(f"session closed: {ev.reason}", None)

    @ctx.room.on("participant_disconnected")
    def on_left(p: rtc.RemoteParticipant) -> None:
        if p.identity == participant.identity:
            end("user left", None)

    bump()
    # Static greeting through TTS only: no LLM call. It is the same agent speech that
    # already bumps the idle clock above, so the idle window starts fresh when it
    # plays; the hard cap runs from session start regardless.
    session.say(greeting(meta.player_name))


if __name__ == "__main__":
    cli.run_app(server)
