"use client";

// Push-to-talk voice scorekeeping ("walkie-talkie"). Joins the per-game LiveKit
// room, keeps the mic published but muted, and opens the channel only while
// the talk button (or Space) is held. On release it commits the turn to the
// agent using LiveKit manual turn control. The agent's tools call back into
// this tab over RPC, and runVoiceTool runs the existing server actions under
// the signed-in scorekeeper's session.
//
// LiveKit React pieces used here (not the full chat/transcript prefabs):
// useVoiceAssistant, BarVisualizer, RoomAudioRenderer, StartAudio.
// Docs: https://docs.livekit.io/agents/logic/turns/#manual
//       https://docs.livekit.io/transport/data/rpc/
//       https://docs.livekit.io/reference/components/react/hook/usevoiceassistant/
//       https://docs.livekit.io/reference/components/react/component/barvisualizer/

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  createLocalAudioTrack,
  type LocalAudioTrack,
  type RpcInvocationData,
} from "livekit-client";
import {
  BarVisualizer,
  RoomAudioRenderer,
  RoomContext,
  StartAudio,
  useTranscriptions,
  useVoiceAssistant,
} from "@livekit/components-react";
import { runVoiceTool, type VoiceContext, type VoiceDeps } from "@/lib/voice/commands";
import {
  chirpsEnabled as readChirpsEnabled,
  playChirp,
  setChirpsEnabled,
  unlockChirps,
} from "@/lib/voice/chirp";
import {
  LOG_RPC,
  PTT_CANCEL,
  PTT_END,
  PTT_START,
  VOICE_TOOLS,
  rpcMethod,
  type ToolResult,
} from "@/lib/voice/protocol";
import { VOICE_HELP } from "@/lib/voice/help";
import type { VoiceLogEntry } from "@/lib/voice/log";
import { logVoice } from "@/app/score/[gameId]/actions";

type Status = "idle" | "connecting" | "paused" | "resuming" | "waiting" | "ready" | "talking" | "error";
type Line = { id: string; who: "you" | "agent"; text: string; at: number };

// Keep listening a beat after release so the last word isn't clipped.
const RELEASE_TAIL_MS = 250;
// Agent minutes bill for as long as the agent is in the room, so pause (leave
// the room, which ends the agent's session) after a quiet spell or once the
// page has been hidden a while. The next press reconnects.
const IDLE_LEAVE_MS = 3 * 60 * 1000;
const HIDDEN_LEAVE_MS = 2 * 60 * 1000;

// The voice panel is tinted and outlined in ice so it stands apart from the
// rest of the scoring screen, idle or live.
const VOICE_PANEL = "panel-bare p-3 border border-ice/50 bg-ice/[0.06]";

function HelpIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01" />
    </svg>
  );
}

function BellIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  );
}

function MicIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function LeaveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Leave voice"
      title="Leave voice"
      className="shrink-0 size-9 grid place-items-center rounded-full text-ink-faint hover:text-ink hover:bg-board-3"
    >
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <path d="M5 5l10 10M15 5L5 15" />
      </svg>
    </button>
  );
}

// The agent's spoken acks after a write (WRITE_ACK in apps/agents/scorekeeper/src/moth_agent/tools.py).
const SHORT_ACK =
  /^(goal's in|penalty's in|puck's dropped|clock's (running|stopped|set)|end of the period|scratched that|marked out|sub's in)\.?$/i;

function agentIdentityIn(room: Room | null): string | null {
  if (!room) return null;
  for (const p of room.remoteParticipants.values()) if (p.isAgent) return p.identity;
  return null;
}

async function rpcToAgent(room: Room | null, method: string) {
  const agent = agentIdentityIn(room);
  if (!room || !agent) throw new Error("The voice agent isn't connected.");
  await room.localParticipant.performRpc({ destinationIdentity: agent, method, payload: "" });
}

type Props = {
  gameId: string;
  getContext: () => VoiceContext;
  deps: VoiceDeps;
  /** Called when a new command starts, so the tab can freeze the event clock. */
  onTalkStart: () => void;
  disabled?: boolean;
  /** A sheet covers the panel (the lineup): also show a talk bar docked above it. */
  docked?: boolean;
};

export function VoiceControl({ gameId, getContext, deps, onTalkStart, disabled, docked = false }: Props) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [rpcLines, setRpcLines] = useState<Line[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  const [chirpsOn, setChirpsOn] = useState(true);

  const roomRef = useRef<Room | null>(null);
  const micRef = useRef<LocalAudioTrack | null>(null);
  const talkingRef = useRef(false);
  const pendingAskRef = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lineId = useRef(0);

  // Latest props for RPC handlers registered once per connection.
  const live = useRef({ getContext, deps, onTalkStart });
  useEffect(() => {
    live.current = { getContext, deps, onTalkStart };
  }, [getContext, deps, onTalkStart]);

  const pushLine = useCallback((who: Line["who"], text: string) => {
    const t = text.trim();
    if (!t) return;
    setRpcLines((ls) => [...ls.slice(-3), { id: `rpc-${++lineId.current}`, who, text: t, at: Date.now() }]);
  }, []);

  // Voice log: queue entries and save them about once a second, in order.
  // Best effort, so a failed write never gets in the way of scoring.
  const logQueue = useRef<VoiceLogEntry[]>([]);
  const logTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueLog = useCallback(
    (entry: VoiceLogEntry) => {
      logQueue.current.push(entry);
      if (logTimer.current) return;
      logTimer.current = setTimeout(() => {
        logTimer.current = null;
        const entries = logQueue.current.splice(0);
        logVoice({ gameId, entries }).catch(() => {});
      }, 1000);
    },
    [gameId],
  );

  const agentIdentity = () => agentIdentityIn(roomRef.current);

  const leave = useCallback(async (pause = false) => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    talkingRef.current = false;
    const current = roomRef.current;
    roomRef.current = null;
    setRoom(null);
    micRef.current?.stop();
    micRef.current = null;
    if (current) await current.disconnect();
    setStatus(pause ? "paused" : "idle");
  }, []);

  const bumpIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      if (!talkingRef.current) void leave(true);
    }, IDLE_LEAVE_MS);
  }, [leave]);

  const join = useCallback(async (resume = false) => {
    setError(null);
    setStatus(resume ? "resuming" : "connecting");
    setChirpsOn(readChirpsEnabled());
    try {
      await unlockChirps();
      const res = await fetch("/api/voice/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId }),
      });
      const body = (await res.json()) as { serverUrl?: string; token?: string; error?: string };
      if (!res.ok || !body.serverUrl || !body.token) throw new Error(body.error ?? "Couldn't start voice.");

      // Open the mic before any agent audio plays: on iPhones, starting the mic
      // switches the audio session and silences whatever is already playing,
      // which swallowed the agent's greeting.
      const mic = await createLocalAudioTrack({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      micRef.current = mic;

      const next = new Room();
      roomRef.current = next;

      // Tool RPCs from the agent. Only an agent participant may call them.
      for (const tool of VOICE_TOOLS) {
        next.registerRpcMethod(rpcMethod(tool), async (data: RpcInvocationData) => {
          const caller = next.remoteParticipants.get(data.callerIdentity);
          if (!caller?.isAgent) return JSON.stringify({ ok: false, error: "Not allowed." } satisfies ToolResult);
          let args: Record<string, unknown> = {};
          try {
            args = data.payload ? (JSON.parse(data.payload) as Record<string, unknown>) : {};
          } catch {
            /* treat as no args */
          }
          const { getContext: ctx, deps: d } = live.current;
          const result = await runVoiceTool(tool, args, ctx(), d);
          queueLog({ kind: "tool", tool, args, result });
          pendingAskRef.current = !result.ok && "ask" in result;
          // Show the detailed read-back or question on screen; the agent only
          // speaks a one-word ack on success.
          if ("say" in result && result.say) pushLine("agent", result.say);
          else if ("ask" in result && result.ask) pushLine("agent", result.ask);
          else if ("error" in result && result.error) pushLine("agent", result.error);
          return JSON.stringify(result);
        });
      }

      next.registerRpcMethod(LOG_RPC, async (data: RpcInvocationData) => {
        if (!next.remoteParticipants.get(data.callerIdentity)?.isAgent) return "denied";
        try {
          const { kind, text } = JSON.parse(data.payload) as { kind?: unknown; text?: unknown };
          if ((kind === "user" || kind === "agent") && typeof text === "string") queueLog({ kind, text });
        } catch {
          /* ignore a malformed line */
        }
        return "ok";
      });

      const syncAgent = () => {
        if (talkingRef.current) return;
        setStatus(agentIdentityIn(next) ? "ready" : "waiting");
      };
      next.on(RoomEvent.ParticipantConnected, syncAgent);
      next.on(RoomEvent.ParticipantDisconnected, syncAgent);
      next.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === next) void leave(true);
      });

      await next.connect(body.serverUrl, body.token);
      await next.startAudio();
      // Mount the audio renderer now: the agent greets as soon as it joins,
      // often before the mic below is ready.
      setRoom(next);

      // Publish the mic once, muted: a press only flips mute, so it's instant.
      // The agent waits for this publish before it greets.
      await next.localParticipant.publishTrack(mic);
      await mic.mute();

      setStatus(agentIdentityIn(next) ? "ready" : "waiting");
      bumpIdle();
    } catch (e) {
      await leave();
      setError(e instanceof Error ? e.message : "Couldn't start voice.");
      setStatus("error");
    }
  }, [gameId, bumpIdle, leave, pushLine, queueLog]);

  const press = useCallback(async () => {
    if (talkingRef.current || !micRef.current || !agentIdentity()) return;
    talkingRef.current = true;
    setStatus("talking");
    setError(null);
    bumpIdle();
    // A new command freezes the event clock now. An answer to the agent's
    // question keeps the clock from the original command.
    if (!pendingAskRef.current) live.current.onTalkStart();
    try {
      await unlockChirps();
      // Chirp first, while the published track is still muted, then open STT.
      await playChirp("open");
      if (!talkingRef.current) return;
      await rpcToAgent(roomRef.current, PTT_START);
      await micRef.current.unmute();
    } catch (e) {
      talkingRef.current = false;
      bumpIdle();
      await micRef.current?.mute();
      setError(e instanceof Error ? e.message : "Couldn't open the channel.");
      setStatus(agentIdentity() ? "ready" : "waiting");
    }
  }, [bumpIdle]);

  const release = useCallback(async (cancel = false) => {
    if (!talkingRef.current) return;
    if (!cancel) await new Promise((r) => setTimeout(r, RELEASE_TAIL_MS));
    talkingRef.current = false;
    bumpIdle();
    await micRef.current?.mute();
    setStatus(agentIdentity() ? "ready" : "waiting");
    // Close chirp after mute so it cannot reach STT, even acoustically.
    void playChirp("close");
    try {
      await rpcToAgent(roomRef.current, cancel ? PTT_CANCEL : PTT_END);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The agent didn't get that.");
    }
  }, [bumpIdle]);

  // Pause once the page has been hidden a while (phone locked, app switched).
  // Mobile browsers may freeze the timer, so also check on return.
  useEffect(() => {
    if (!room) return;
    let hiddenAt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onChange = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) {
        hiddenAt = Date.now();
        timer = setTimeout(() => void leave(true), HIDDEN_LEAVE_MS);
      } else if (hiddenAt && Date.now() - hiddenAt >= HIDDEN_LEAVE_MS) {
        void leave(true);
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      if (timer) clearTimeout(timer);
    };
  }, [room, leave]);

  // Hold Space to talk, unless typing in a field or a sheet input.
  useEffect(() => {
    if (status !== "ready" && status !== "talking") return;
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e.target)) return;
      e.preventDefault();
      void press();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      void release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [status, press, release]);

  useEffect(() => () => void leave(), [leave]);

  const toggleChirps = () => {
    const next = !chirpsOn;
    setChirpsEnabled(next);
    setChirpsOn(next);
  };

  if (status === "paused" || status === "resuming") {
    const resuming = status === "resuming";
    return (
      <div className={`${VOICE_PANEL} space-y-2`}>
        <div className="flex items-center gap-2">
          <span aria-hidden className={`shrink-0 size-2 rounded-full ${resuming ? "bg-gold" : "bg-ink-faint"}`} />
          <div className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink" aria-live="polite">
            {resuming ? "Reconnecting…" : "Paused"}
          </div>
          <LeaveButton onClick={() => void leave()} />
        </div>
        <div className="flex flex-col items-center gap-2 py-1 text-center select-none [-webkit-touch-callout:none]">
          <button
            type="button"
            aria-label="Reconnect voice"
            disabled={disabled || resuming}
            onClick={() => void join(true)}
            className="size-24 grid place-items-center rounded-full border-2 bg-board-3 text-ice border-ice/50 disabled:opacity-50"
          >
            <MicIcon size={36} />
          </button>
          <div>
            <div className="text-[15px] font-semibold text-ink">{resuming ? "Waking the scorekeeper…" : "Tap to reconnect"}</div>
            <div className="text-[12px] text-ink-faint">
              {resuming ? "Hold to talk once it says Ready." : "Voice pauses when it's quiet, to save minutes."}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Kept at the same spot in both trees below, so it doesn't remount (and cut
  // off the agent's greeting) when the panel switches to the live view.
  const audio = room ? (
    <RoomContext.Provider value={room}>
      <RoomAudioRenderer />
    </RoomContext.Provider>
  ) : null;

  if (!room || status === "idle" || status === "connecting" || status === "error") {
    return (
      <>
      {audio}
      <div className={`${VOICE_PANEL} flex items-center gap-3`}>
        <span className="shrink-0 size-10 grid place-items-center rounded-full bg-ice/15 text-ice">
          <MicIcon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[15px] text-ink">Use your voice</div>
          <div className="text-[12px] text-ink-faint">Call out goals, penalties, the clock and lineup changes.</div>
          {error && (
            <div role="alert" className="text-loss text-[12px] mt-1">
              {error}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void join()}
          disabled={disabled || status === "connecting"}
          className="shrink-0 min-h-[44px] px-4 font-semibold text-[14px] text-ice border border-ice/50 rounded-[2px] hover:border-ice disabled:opacity-50"
        >
          {/* Not "Start": the clock's START is on the same screen. Outlined so
              it doesn't outweigh the scoring buttons. */}
          {status === "connecting" ? "Connecting…" : "Turn on voice"}
        </button>
      </div>
      </>
    );
  }

  return (
    <>
    {audio}
    <RoomContext.Provider value={room}>
      <VoiceSession
        status={status}
        error={error}
        rpcLines={rpcLines}
        chirpsOn={chirpsOn}
        disabled={disabled}
        docked={docked}
        onPress={press}
        onRelease={release}
        onLeave={() => void leave()}
        onToggleChirps={toggleChirps}
      />
    </RoomContext.Provider>
    </>
  );
}

function VoiceSession({
  status,
  error,
  rpcLines,
  chirpsOn,
  disabled,
  docked,
  onPress,
  onRelease,
  onLeave,
  onToggleChirps,
}: {
  status: Status;
  error: string | null;
  rpcLines: Line[];
  chirpsOn: boolean;
  disabled?: boolean;
  docked?: boolean;
  onPress: () => Promise<void>;
  onRelease: (cancel?: boolean) => Promise<void>;
  onLeave: () => void;
  onToggleChirps: () => void;
}) {
  const { state, audioTrack } = useVoiceAssistant();
  const streams = useTranscriptions();
  const [helpOpen, setHelpOpen] = useState(false);
  const talking = status === "talking";

  const label = talking
    ? "Listening…"
    : state === "thinking"
      ? "Thinking…"
      : state === "speaking"
        ? "Speaking…"
        : status === "waiting" || state === "connecting" || state === "disconnected"
          ? "Waiting for scorekeeper…"
          : "Ready";
  // Dot colour: red while you talk, gold while the agent works, ice when ready.
  const dot = talking ? "bg-goal" : label === "Ready" ? "bg-ice" : label.startsWith("Waiting") ? "bg-ink-faint" : "bg-gold";

  const lines = visibleLines(rpcLines, streams);
  const talkButton = (size: string, icon: number) => (
    <button
      type="button"
      aria-pressed={talking}
      aria-label={talking ? "Release to send" : "Push to talk"}
      disabled={disabled || (status !== "ready" && !talking)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        void onPress();
      }}
      onPointerUp={() => void onRelease()}
      onPointerCancel={() => void onRelease(true)}
      onContextMenu={(e) => e.preventDefault()}
      style={{ touchAction: "none", WebkitTouchCallout: "none", userSelect: "none" }}
      className={`${size} shrink-0 grid place-items-center rounded-full border-2 transition-colors disabled:opacity-50 ${
        talking ? "bg-goal text-ink border-goal" : "bg-board-3 text-ice border-ice/50"
      }`}
    >
      <MicIcon size={icon} />
    </button>
  );
  const lastLine = lines.at(-1);

  return (
    <div className={`${VOICE_PANEL} space-y-2`}>
      <div className="flex items-center gap-2">
        <span aria-hidden className={`shrink-0 size-2 rounded-full ${dot}`} />
        <div className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink" aria-live="polite">
          {label}
        </div>
        <button
          type="button"
          onClick={() => setHelpOpen((o) => !o)}
          aria-expanded={helpOpen}
          aria-controls="voice-help"
          aria-label="What can I say?"
          title="What can I say?"
          className={`shrink-0 size-9 grid place-items-center rounded-full hover:bg-board-3 ${helpOpen ? "text-ice bg-board-3" : "text-ink-faint"}`}
        >
          <HelpIcon />
        </button>
        <button
          type="button"
          onClick={onToggleChirps}
          aria-pressed={chirpsOn}
          aria-label={chirpsOn ? "Turn chirps off" : "Turn chirps on"}
          title={chirpsOn ? "Chirps on" : "Chirps off"}
          className={`shrink-0 size-9 grid place-items-center rounded-full hover:bg-board-3 ${chirpsOn ? "text-ice" : "text-ink-faint"}`}
        >
          <BellIcon off={!chirpsOn} />
        </button>
        <LeaveButton onClick={onLeave} />
      </div>
      {helpOpen && (
        <div id="voice-help" className="border-t border-b border-rule py-2 space-y-2">
          <p className="text-[13px] font-semibold text-ink">Hold the mic and say one thing at a time:</p>
          {VOICE_HELP.map((g) => (
            <div key={g.title}>
              <div className="text-[12px] font-semibold text-ink-dim">{g.title}</div>
              <ul className="text-[13px] text-ink leading-snug">
                {g.examples.map((e) => (
                  <li key={e.say}>“{e.say}”</li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[12px] text-ink-faint">Anything else, like finalizing the game, is on the screen.</p>
        </div>
      )}
      <StartAudio
        label="Tap to hear the agent"
        className="w-full min-h-[40px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px]"
      />
      <div className="flex flex-col items-center gap-2 py-1 select-none [-webkit-touch-callout:none]">
        {talkButton("size-24", 36)}
        <div className="flex items-center gap-2" aria-hidden>
          <span className="text-[15px] font-semibold text-ink">{talking ? "Release to send" : "Hold to talk"}</span>
          <BarVisualizer
            state={state}
            trackRef={audioTrack}
            barCount={5}
            options={{ minHeight: 15, maxHeight: 100 }}
            className="voice-meter shrink-0"
          />
        </div>
        <div className="hidden sm:block -mt-2 text-[12px] text-ink-faint" aria-hidden>
          or hold Space
        </div>
      </div>
      {error && <div className="text-loss text-[12px]">{error}</div>}
      {/* The lineup sheet covers the panel: keep push-to-talk reachable above it.
          Sheets leave room for it (see .voice-dock in LiveScoring's Sheet). */}
      {docked && (
        <div className="voice-dock fixed inset-x-0 bottom-0 z-40 border-t border-rule-strong bg-board-2 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] select-none [-webkit-touch-callout:none]">
          <div className="mx-auto max-w-xl flex items-center gap-3">
            {talkButton("size-16", 28)}
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-ink">{talking ? "Release to send" : `Hold to talk · ${label}`}</div>
              {lastLine && (
                <div className="text-[13px] text-ink-dim truncate" aria-live="polite">
                  {lastLine.who === "you" ? "You: " : ""}
                  {lastLine.text}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {lines.length > 0 && (
        <ul className="space-y-1 text-[12px]" aria-live="polite">
          {lines.map((l) => (
            <li key={l.id} className={l.who === "you" ? "text-ink-faint" : "text-ink"}>
              <span className="eyebrow text-[12px] mr-1">{l.who === "you" ? "You" : "Agent"}</span>
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One timeline, oldest first, of what you said, what the agent said, and the
// detailed result of each tool call. The agent only speaks a one-word ack
// ("Goal's in.") after a write, so those are dropped in favour of the tool line.
function visibleLines(
  rpcLines: Line[],
  streams: { text: string; participantInfo: { identity: string }; streamInfo: { id: string; timestamp: number } }[],
): Line[] {
  const seen = new Set(rpcLines.map((l) => l.text));
  const out: Line[] = [...rpcLines];
  for (const s of streams) {
    const text = s.text.trim();
    if (!text || seen.has(text)) continue;
    const who = s.participantInfo.identity.startsWith("scorekeeper-") ? "you" : "agent";
    if (who === "agent" && SHORT_ACK.test(text)) continue;
    seen.add(text);
    out.push({ id: s.streamInfo.id, who, text, at: s.streamInfo.timestamp });
  }
  return out.sort((a, b) => a.at - b.at).slice(-6);
}
