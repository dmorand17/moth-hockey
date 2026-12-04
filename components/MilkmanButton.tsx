"use client";

// "Ask the Milkman": a floating, voice-only assistant for signed-in users.
// Tap to start a short session (mic on, agent greets, turn detection on the
// agent side). Shows a LiveKit BarVisualizer and live captions of the answer;
// there's no text input. The agent ends the session when you say bye, after 30 s
// without activity, or at a 3 minute cap; the tab's own timers are a backstop.
// Docs: https://docs.livekit.io/reference/components/react/hook/usevoiceassistant/
//       https://docs.livekit.io/reference/components/react/component/barvisualizer/

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Room, RoomEvent, type RpcInvocationData } from "livekit-client";
import {
  BarVisualizer,
  RoomAudioRenderer,
  RoomContext,
  StartAudio,
  useVoiceAssistant,
} from "@livekit/components-react";
import { MILKMAN_IDLE_MS, MILKMAN_MAX_MS } from "@/lib/milkman/config";
import { createMilkmanRpc } from "@/lib/milkman/rpc-handlers";
import { activeCheckIn } from "@/lib/milkman/checkin-registry";
import { listMyUpcomingGames, preflightBoardPost } from "@/app/milkman-actions";
import { setAvailability } from "@/app/account/actions";
import { createPost } from "@/app/post-actions";
import "./milkman.css";

type Status = "idle" | "connecting" | "live" | "error";

export function MilkmanButton() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const router = useRouter();
  const roomRef = useRef<Room | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (capTimer.current) clearTimeout(capTimer.current);
    idleTimer.current = capTimer.current = null;
  };

  const leave = useCallback(async () => {
    clearTimers();
    const current = roomRef.current;
    roomRef.current = null;
    setRoom(null);
    setPendingLabel(null);
    setStatus("idle");
    if (current) await current.disconnect();
  }, []);

  // Called whenever the agent or the person is talking; restarts the idle clock.
  const bumpIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => void leave(), MILKMAN_IDLE_MS);
  }, [leave]);

  const join = useCallback(async () => {
    setError(null);
    setStatus("connecting");
    try {
      const res = await fetch("/api/milkman/token", { method: "POST" });
      if (res.status === 401) throw new Error("Sign in to ask the Milkman.");
      if (res.status === 429) throw new Error("You've asked a lot. Try again in a few minutes.");
      if (!res.ok) throw new Error("The Milkman is unavailable right now.");
      const body = (await res.json()) as { serverUrl: string; token: string; playerId: string | null };

      const next = new Room({ audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      roomRef.current = next;
      next.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === next) void leave();
      });
      // Agent left (idle cap, hard cap) -> close the panel.
      next.on(RoomEvent.ParticipantDisconnected, (p) => {
        if (p.isAgent && roomRef.current === next) void leave();
      });
      next.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (speakers.length > 0) bumpIdle();
      });

      // The agent asks this tab to open pages and, after a spoken yes, to run the
      // person's own actions (mark in or out, post). Only the agent may call these.
      const rpc = createMilkmanRpc({
        navigate: (path) => router.push(path),
        refresh: () => router.refresh(),
        listGames: listMyUpcomingGames,
        preflightPost: preflightBoardPost,
        setAvailability: (gameId, status) => setAvailability({ gameId, status }),
        post: (text) => createPost({ body: text, gameId: null }),
        onPending: setPendingLabel,
        // On the pre-game check-in screen the Milkman ticks and unticks its list.
        checkIn: activeCheckIn,
        myPlayerId: body.playerId,
      });
      for (const method of rpc.methods) {
        next.registerRpcMethod(method, async (data: RpcInvocationData) => {
          const caller = next.remoteParticipants.get(data.callerIdentity);
          if (!caller?.isAgent) return JSON.stringify({ ok: false, error: "Not allowed." });
          bumpIdle();
          return JSON.stringify(await rpc.handle(method, data.payload));
        });
      }

      // leave() (Done, or the live screen hanging up) may run during any await:
      // stop rather than open a mic nobody can see.
      const left = () => roomRef.current !== next;
      await next.connect(body.serverUrl, body.token);
      if (left()) return void (await next.disconnect());
      await next.startAudio();
      await next.localParticipant.setMicrophoneEnabled(true);
      if (left()) return void (await next.disconnect());

      setRoom(next);
      setStatus("live");
      bumpIdle();
      capTimer.current = setTimeout(() => void leave(), MILKMAN_MAX_MS);
    } catch (e) {
      await leave();
      setError(e instanceof Error ? e.message : "Couldn't start the Milkman.");
      setStatus("error");
    }
  }, [bumpIdle, leave, router]);

  useEffect(() => () => void leave(), [leave]);
  // The live scoring screen (HideChrome) hides this button; hang up rather than
  // keep a hidden mic open next to the voice scorekeeper.
  useEffect(() => {
    const onImmersive = () => void leave();
    window.addEventListener("moth:immersive", onImmersive);
    return () => window.removeEventListener("moth:immersive", onImmersive);
  }, [leave]);

  return (
    <div className="milkman-root">
      {room && status === "live" ? (
        <RoomContext.Provider value={room}>
          <RoomAudioRenderer />
          <MilkmanPanel onLeave={() => void leave()} pending={pendingLabel} />
        </RoomContext.Provider>
      ) : (
        <div className="flex flex-col items-end gap-2">
          {error && (
            <div role="alert" className="panel-bare px-3 py-2 text-[12px] text-goal max-w-[240px]">
              {error}
            </div>
          )}
          <button
            type="button"
            onClick={() => void join()}
            disabled={status === "connecting"}
            className={`inline-flex items-center gap-2 h-14 pl-4 pr-5 font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-full shadow-lg hover:border-ice disabled:opacity-60 ${status === "connecting" ? "animate-pulse" : ""}`}
          >
            {/* Milk carton, three-quarter view: top fin, gable roof, front and side panels, a drop on the front. */}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-7 w-7">
              <path d="M9 2h6v2H9z" />
              <path d="M6 10l3-6h6l3 6v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z" />
              <path d="M15 4l-3 6v11M6 10h12" />
              <path d="M9 13.2c-.9 1.1-1.4 1.9-1.4 2.5a1.4 1.4 0 0 0 2.8 0c0-.6-.5-1.4-1.4-2.5z" />
            </svg>
            {status === "connecting" ? "CONNECTING…" : "ASK THE MILKMAN"}
          </button>
        </div>
      )}
    </div>
  );
}

function MilkmanPanel({ onLeave, pending }: { onLeave: () => void; pending: string | null }) {
  const { state, audioTrack, agentTranscriptions } = useVoiceAssistant();
  const caption = agentTranscriptions[agentTranscriptions.length - 1]?.text?.trim() ?? "";
  const label =
    state === "speaking"
      ? "Milkman is talking…"
      : state === "thinking"
        ? "Thinking…"
        : state === "listening"
          ? "Listening. Go ahead and ask."
          : "Calling the Milkman…";

  return (
    <div role="dialog" aria-label="Milkman" className="panel-bare w-[min(320px,calc(100vw-32px))] p-3 space-y-2 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <div className="eyebrow text-[11px] text-ink-faint">{label}</div>
        <button type="button" onClick={onLeave} className="eyebrow text-[10px] text-ink-faint hover:text-ink min-h-[32px] px-2">
          Done
        </button>
      </div>
      <StartAudio
        label="Tap to hear the Milkman"
        className="w-full min-h-[40px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px]"
      />
      <div className="flex items-center gap-3">
        <BarVisualizer state={state} trackRef={audioTrack} barCount={5} options={{ minHeight: 15, maxHeight: 100 }} className="milkman-meter shrink-0" aria-hidden />
        <p aria-live="polite" className="text-[14px] text-ink min-h-[40px] flex-1">
          {caption || <span className="text-ink-faint">Try “check the standings” or “mark me out”</span>}
        </p>
      </div>
      {pending && (
        <p role="status" className="text-[12px] text-ice border-t border-rule pt-2 break-words">
          Waiting for your “yes”: {pending}
        </p>
      )}
    </div>
  );
}
