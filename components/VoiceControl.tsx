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
import type { VoiceLogEntry } from "@/lib/voice/log";
import { logVoice } from "@/app/score/[gameId]/actions";

type Status = "idle" | "connecting" | "waiting" | "ready" | "talking" | "error";
type Line = { id: string; who: "you" | "agent"; text: string; at: number };

// Keep listening a beat after release so the last word isn't clipped.
const RELEASE_TAIL_MS = 250;
// Leave the room after this long without a press, so agent minutes stop.
const IDLE_LEAVE_MS = 15 * 60 * 1000;

const SHORT_ACK = /^(logged|done|undone|started|stopped)\.?$/i;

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
};

export function VoiceControl({ gameId, getContext, deps, onTalkStart, disabled }: Props) {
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

  const leave = useCallback(async () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    talkingRef.current = false;
    const current = roomRef.current;
    roomRef.current = null;
    setRoom(null);
    micRef.current?.stop();
    micRef.current = null;
    if (current) await current.disconnect();
    setStatus("idle");
  }, []);

  const bumpIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      void leave();
    }, IDLE_LEAVE_MS);
  }, [leave]);

  const join = useCallback(async () => {
    setError(null);
    setStatus("connecting");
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
        if (roomRef.current === next) void leave();
      });

      await next.connect(body.serverUrl, body.token);
      await next.startAudio();

      // Publish the mic once, muted: a press only flips mute, so it's instant.
      const mic = await createLocalAudioTrack({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      await next.localParticipant.publishTrack(mic);
      await mic.mute();
      micRef.current = mic;

      setRoom(next);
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
      await micRef.current?.mute();
      setError(e instanceof Error ? e.message : "Couldn't open the channel.");
      setStatus(agentIdentity() ? "ready" : "waiting");
    }
  }, [bumpIdle]);

  const release = useCallback(async (cancel = false) => {
    if (!talkingRef.current) return;
    if (!cancel) await new Promise((r) => setTimeout(r, RELEASE_TAIL_MS));
    talkingRef.current = false;
    await micRef.current?.mute();
    setStatus(agentIdentity() ? "ready" : "waiting");
    // Close chirp after mute so it cannot reach STT, even acoustically.
    void playChirp("close");
    try {
      await rpcToAgent(roomRef.current, cancel ? PTT_CANCEL : PTT_END);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The agent didn't get that.");
    }
  }, []);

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

  if (!room || status === "idle" || status === "connecting" || status === "error") {
    return (
      <div className="panel-bare p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow text-[11px] text-ink-faint">Voice scorekeeping</div>
          {error && <div className="text-goal text-[12px] mt-1">{error}</div>}
        </div>
        <button
          type="button"
          onClick={() => void join()}
          disabled={disabled || status === "connecting"}
          className="min-h-[40px] px-4 font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px] hover:border-ice disabled:opacity-50"
        >
          {status === "connecting" ? "JOINING…" : "JOIN VOICE"}
        </button>
      </div>
    );
  }

  return (
    <RoomContext.Provider value={room}>
      <RoomAudioRenderer />
      <VoiceSession
        status={status}
        error={error}
        rpcLines={rpcLines}
        chirpsOn={chirpsOn}
        disabled={disabled}
        onPress={press}
        onRelease={release}
        onLeave={() => void leave()}
        onToggleChirps={toggleChirps}
      />
    </RoomContext.Provider>
  );
}

function VoiceSession({
  status,
  error,
  rpcLines,
  chirpsOn,
  disabled,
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
  onPress: () => Promise<void>;
  onRelease: (cancel?: boolean) => Promise<void>;
  onLeave: () => void;
  onToggleChirps: () => void;
}) {
  const { state, audioTrack } = useVoiceAssistant();
  const streams = useTranscriptions();
  const talking = status === "talking";

  const label = talking
    ? "Listening…"
    : state === "thinking"
      ? "Thinking…"
      : state === "speaking"
        ? "Speaking…"
        : status === "waiting" || state === "connecting" || state === "disconnected"
          ? "Waiting for scorekeeper…"
          : "Voice ready · push to talk (or Space)";

  const lines = visibleLines(rpcLines, streams);

  return (
    <div className="panel-bare p-3 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="eyebrow text-[11px] text-ink-faint">{label}</div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleChirps}
            aria-pressed={chirpsOn}
            className="eyebrow text-[10px] text-ink-faint hover:text-ink min-h-[32px] px-2"
          >
            {chirpsOn ? "Chirp on" : "Chirp off"}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="eyebrow text-[10px] text-ink-faint hover:text-ink min-h-[32px] px-2"
          >
            Leave
          </button>
        </div>
      </div>
      <StartAudio
        label="Tap to hear the agent"
        className="w-full min-h-[40px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px]"
      />
      <div className="flex items-center gap-3">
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
          className={`shrink-0 size-14 grid place-items-center rounded-full border transition-colors disabled:opacity-50 ${
            talking ? "bg-goal text-ink border-goal" : "bg-board-3 text-ice border-ice/40"
          }`}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
        <span className="eyebrow text-[12px] text-ink-faint" aria-hidden>
          {talking ? "Release to send" : "Push to talk"}
        </span>
        <BarVisualizer
          state={state}
          trackRef={audioTrack}
          barCount={5}
          options={{ minHeight: 15, maxHeight: 100 }}
          className="voice-meter shrink-0 ml-auto"
          aria-hidden
        />
      </div>
      {error && <div className="text-goal text-[12px]">{error}</div>}
      {lines.length > 0 && (
        <ul className="space-y-1 text-[12px]" aria-live="polite">
          {lines.map((l) => (
            <li key={l.id} className={l.who === "you" ? "text-ink-faint" : "text-ink"}>
              <span className="eyebrow text-[10px] mr-1">{l.who === "you" ? "You" : "Agent"}</span>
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
// ("Logged.") after a write, so those are dropped in favour of the tool line.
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
