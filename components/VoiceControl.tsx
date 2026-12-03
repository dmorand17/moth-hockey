"use client";

// Push-to-talk voice scorekeeping ("walkie-talkie"). Joins the per-game LiveKit
// room, keeps the mic published but muted, and opens the channel only while
// the talk button (or Space) is held. On release it commits the turn to the
// agent using LiveKit manual turn control. The agent's tools call back into
// this tab over RPC, and runVoiceTool runs the existing server actions under
// the signed-in scorekeeper's session.
// Docs: https://docs.livekit.io/agents/logic/turns/#manual
//       https://docs.livekit.io/transport/data/rpc/

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
  type LocalAudioTrack,
  type RemoteTrack,
  type RpcInvocationData,
} from "livekit-client";
import { runVoiceTool, type VoiceContext, type VoiceDeps } from "@/lib/voice/commands";
import {
  PTT_CANCEL,
  PTT_END,
  PTT_START,
  VOICE_TOOLS,
  rpcMethod,
  type ToolResult,
} from "@/lib/voice/protocol";

type Status = "idle" | "connecting" | "waiting" | "ready" | "talking" | "error";
type Line = { id: number; who: "you" | "agent"; text: string };

// Keep listening a beat after release so the last word isn't clipped.
const RELEASE_TAIL_MS = 250;
// Leave the room after this long without a press, so agent minutes stop.
const IDLE_LEAVE_MS = 15 * 60 * 1000;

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
  const [lines, setLines] = useState<Line[]>([]);

  const roomRef = useRef<Room | null>(null);
  const micRef = useRef<LocalAudioTrack | null>(null);
  const audioEls = useRef<HTMLMediaElement[]>([]);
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
    setLines((ls) => [...ls.slice(-3), { id: ++lineId.current, who, text: t }]);
  }, []);

  const agentIdentity = () => agentIdentityIn(roomRef.current);

  const leave = useCallback(async () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    talkingRef.current = false;
    const room = roomRef.current;
    roomRef.current = null;
    micRef.current?.stop();
    micRef.current = null;
    audioEls.current.forEach((el) => el.remove());
    audioEls.current = [];
    if (room) await room.disconnect();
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
    try {
      const res = await fetch("/api/voice/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId }),
      });
      const body = (await res.json()) as { serverUrl?: string; token?: string; error?: string };
      if (!res.ok || !body.serverUrl || !body.token) throw new Error(body.error ?? "Couldn't start voice.");

      const room = new Room();
      roomRef.current = room;

      // Tool RPCs from the agent. Only an agent participant may call them.
      for (const tool of VOICE_TOOLS) {
        room.registerRpcMethod(rpcMethod(tool), async (data: RpcInvocationData) => {
          const caller = room.remoteParticipants.get(data.callerIdentity);
          if (!caller?.isAgent) return JSON.stringify({ ok: false, error: "Not allowed." } satisfies ToolResult);
          let args: Record<string, unknown> = {};
          try {
            args = data.payload ? (JSON.parse(data.payload) as Record<string, unknown>) : {};
          } catch {
            /* treat as no args */
          }
          const { getContext: ctx, deps: d } = live.current;
          const result = await runVoiceTool(tool, args, ctx(), d);
          pendingAskRef.current = !result.ok && "ask" in result;
          return JSON.stringify(result);
        });
      }

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        const el = track.attach();
        el.style.display = "none";
        document.body.appendChild(el);
        audioEls.current.push(el);
      });
      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach().forEach((el) => el.remove());
      });
      const syncAgent = () => {
        if (talkingRef.current) return;
        setStatus(agentIdentity() ? "ready" : "waiting");
      };
      room.on(RoomEvent.ParticipantConnected, syncAgent);
      room.on(RoomEvent.ParticipantDisconnected, syncAgent);
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) void leave();
      });

      // Live captions of what the agent heard and said: useful in a loud rink.
      room.registerTextStreamHandler("lk.transcription", async (reader, participant) => {
        if (reader.info.attributes?.["lk.transcription_final"] === "false") return;
        const text = await reader.readAll();
        pushLine(participant.identity === room.localParticipant.identity ? "you" : "agent", text);
      });

      await room.connect(body.serverUrl, body.token);
      await room.startAudio();

      // Publish the mic once, muted: a press only flips mute, so it's instant.
      const mic = await createLocalAudioTrack({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      await room.localParticipant.publishTrack(mic);
      await mic.mute();
      micRef.current = mic;

      setStatus(agentIdentity() ? "ready" : "waiting");
      bumpIdle();
    } catch (e) {
      await leave();
      setError(e instanceof Error ? e.message : "Couldn't start voice.");
      setStatus("error");
    }
  }, [gameId, bumpIdle, leave, pushLine]);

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

  if (status === "idle" || status === "connecting" || status === "error") {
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

  const talking = status === "talking";
  return (
    <div className="panel-bare p-3 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="eyebrow text-[11px] text-ink-faint">
          {status === "waiting" ? "Waiting for the voice agent…" : talking ? "Listening…" : "Voice ready · hold to talk (or Space)"}
        </div>
        <button
          type="button"
          onClick={() => void leave()}
          className="eyebrow text-[10px] text-ink-faint hover:text-ink min-h-[32px] px-2"
        >
          Leave
        </button>
      </div>
      <button
        type="button"
        aria-pressed={talking}
        disabled={status !== "ready" && !talking}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          void press();
        }}
        onPointerUp={() => void release()}
        onPointerCancel={() => void release(true)}
        onContextMenu={(e) => e.preventDefault()}
        style={{ touchAction: "none", WebkitTouchCallout: "none", userSelect: "none" }}
        className={`w-full min-h-[64px] font-semibold text-[15px] tracking-[0.08em] border rounded-[2px] transition-colors disabled:opacity-50 ${
          talking ? "bg-goal text-ink border-goal" : "bg-board-3 text-ice border-ice/40"
        }`}
      >
        {talking ? "TALKING · RELEASE TO SEND" : "HOLD TO TALK"}
      </button>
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
