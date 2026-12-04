"use client";

// "Ask the Milkman": a floating, voice-only assistant for signed-in users.
// The pill opens a panel with an intro; "Start a conversation" starts a short
// session (mic on, agent greets, turn detection on the agent side). Shows a LiveKit BarVisualizer and live captions of the answer;
// there's no text input. The agent ends the session when you say bye, after 30 s
// without activity, or at a 3 minute cap; the tab's own timers are a backstop.
// Docs: https://docs.livekit.io/reference/components/react/hook/usevoiceassistant/
//       https://docs.livekit.io/reference/components/react/component/barvisualizer/

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Room, RoomEvent, type RpcInvocationData } from "livekit-client";
import {
  BarVisualizer,
  RoomAudioRenderer,
  RoomContext,
  StartAudio,
  useRoomContext,
  useTranscriptions,
  useVoiceAssistant,
} from "@livekit/components-react";
import { MILKMAN_IDLE_MS, MILKMAN_MAX_MS } from "@/lib/milkman/config";
import { createMilkmanRpc } from "@/lib/milkman/rpc-handlers";
import { milkmanIntro } from "@/lib/milkman/intro";
import { MILKMAN_LOG_TOPIC, mergeLog, rpcEntry, toolEntries, transcriptEntry, type LogEntry } from "@/lib/milkman/log";
import { activeCheckIn } from "@/lib/milkman/checkin-registry";
import { listMyUpcomingGames, preflightBoardPost } from "@/app/milkman-actions";
import { setAvailability } from "@/app/account/actions";
import { createPost } from "@/app/post-actions";
import "./milkman.css";

type Status = "idle" | "connecting" | "live" | "error";

export function MilkmanButton({
  firstName,
  canScore,
  showLog,
}: {
  firstName: string | null;
  canScore: boolean;
  /** Admins (and local dev) see the session log: both sides' words, tool calls and tab requests. */
  showLog: boolean;
}) {
  const [log, setLog] = useState<LogEntry[]>([]);
  const addLog = useCallback((entries: LogEntry[]) => {
    if (entries.length > 0) setLog((prev) => mergeLog(prev, entries));
  }, []);
  // Tapping the pill only opens the panel; Start a conversation is what connects.
  const [open, setOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const intro = milkmanIntro({ firstName, canScore });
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
    setLog([]);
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
          const reply = await rpc.handle(method, data.payload);
          addLog([rpcEntry(crypto.randomUUID(), Date.now(), method, data.payload, reply)]);
          return JSON.stringify(reply);
        });
      }

      // What the agent's tools were called with and returned (see lib/milkman/log.ts).
      next.registerTextStreamHandler(MILKMAN_LOG_TOPIC, async (reader) => {
        addLog(toolEntries(await reader.readAll(), reader.info.id, reader.info.timestamp));
      });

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
  }, [addLog, bumpIdle, leave, router]);

  useEffect(() => () => void leave(), [leave]);
  // The live scoring screen (HideChrome) hides this button; hang up rather than
  // keep a hidden mic open next to the voice scorekeeper.
  useEffect(() => {
    const onImmersive = () => void leave();
    window.addEventListener("moth:immersive", onImmersive);
    return () => window.removeEventListener("moth:immersive", onImmersive);
  }, [leave]);

  const live = Boolean(room && status === "live");
  const collapse = () => {
    setOpen(false);
    requestAnimationFrame(() => pillRef.current?.focus());
  };
  // Focus moves into the panel when it opens. It isn't modal: the Milkman opens
  // pages behind it, and the person can keep using them.
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  const panel = (
    <section
      ref={panelRef}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") collapse();
      }}
      style={{ outline: "none" }}
      className="milkman-panel bg-board-2 border border-rule-strong shadow-2xl flex flex-col"
    >
      <header className="flex items-center gap-3 p-3 border-b border-rule shrink-0">
        <span className="grid place-items-center h-10 w-10 rounded-full bg-ice/15 text-ice shrink-0" aria-hidden>
          <MicIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-semibold text-[16px] leading-tight">
            Virtual Milkman
          </h2>
          <p className="text-[12px] text-ink-dim inline-flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${live ? "bg-ice animate-pulse" : status === "connecting" ? "bg-gold" : "bg-win"}`}
              aria-hidden
            />
            {live ? "On the line" : status === "connecting" ? "Connecting…" : "Available now"}
          </p>
        </div>
        <button
          type="button"
          onClick={collapse}
          aria-label="Collapse the Milkman"
          className="grid place-items-center h-11 w-11 -mr-1 text-ink-dim hover:text-ink shrink-0"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-5 w-5">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </header>
      <div className="p-3 space-y-3 overflow-y-auto">
        {live ? (
          <>
            <MilkmanLive onLeave={() => void leave()} pending={pendingLabel} onTranscripts={showLog ? addLog : undefined} />
            {showLog && <SessionLog log={log} />}
          </>
        ) : (
          <>
            <div className="milkman-bubble bg-board-3 border border-rule rounded-lg rounded-tl-[4px] px-3 py-2.5 space-y-1.5 text-[14px] leading-snug text-ink">
              <p>{intro.greeting}</p>
              <ul className="space-y-1.5 pl-4 list-disc marker:text-ice">
                {intro.items.map((item) => (
                  <li key={item.label}>
                    {item.label} <span className="text-ink-dim">· “{item.example}”</span>
                  </li>
                ))}
              </ul>
            </div>
            {error && (
              <p role="alert" className="text-[13px] text-goal">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void join()}
              disabled={status === "connecting"}
              className={`w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-lg bg-ice text-board font-semibold text-[15px] tracking-[0.02em] hover:brightness-110 disabled:opacity-70 ${status === "connecting" ? "animate-pulse" : ""}`}
            >
              <MicIcon className="h-5 w-5" />
              {status === "connecting" ? "Connecting…" : "Start a conversation"}
            </button>
            <p className="text-[12px] text-ink-faint text-center">Uses your microphone.</p>
            {showLog && log.length > 0 && <SessionLog log={log} title="Last session log" />}
            <div className="border-t border-rule pt-3 space-y-2 text-[13px] text-ink-faint">
              <p className="flex items-center gap-2">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-4 w-4 shrink-0">
                  <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
                </svg>
                <span>
                  Call the Milkman: <span className="eyebrow text-[10px]">coming soon</span>
                </span>
              </p>
              <p>Ends when you say bye, or after 30 seconds of quiet.</p>
            </div>
          </>
        )}
      </div>
    </section>
  );

  const content = (
    <div className={`milkman-root ${open ? "milkman-open" : ""}`}>
      {open ? (
        panel
      ) : (
        <button
          ref={pillRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="inline-flex items-center gap-2 h-14 pl-4 pr-5 font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-full shadow-lg hover:border-ice"
        >
          {/* Milk carton, three-quarter view: top fin, gable roof, front and side panels, a drop on the front. */}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-7 w-7">
            <path d="M9 2h6v2H9z" />
            <path d="M6 10l3-6h6l3 6v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z" />
            <path d="M15 4l-3 6v11M6 10h12" />
            <path d="M9 13.2c-.9 1.1-1.4 1.9-1.4 2.5a1.4 1.4 0 0 0 2.8 0c0-.6-.5-1.4-1.4-2.5z" />
          </svg>
          {live ? (
            <>
              <span className="h-2 w-2 rounded-full bg-ice animate-pulse" aria-hidden />
              ON THE LINE
            </>
          ) : (
            "ASK THE MILKMAN"
          )}
        </button>
      )}
    </div>
  );

  // The audio keeps playing while the panel is collapsed.
  return room && live ? (
    <RoomContext.Provider value={room}>
      <RoomAudioRenderer />
      {content}
    </RoomContext.Provider>
  ) : (
    content
  );
}

function MicIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function SessionLog({ log, title = "Session log" }: { log: LogEntry[]; title?: string }) {
  const who = { you: "You", milkman: "Milkman", tool: "Tool", tab: "Tab" } as const;
  return (
    <details className="border-t border-rule pt-2 text-[12px]">
      <summary className="eyebrow text-[10px] text-ink-faint cursor-pointer min-h-[32px] flex items-center">
        {title} ({log.length})
      </summary>
      <ol className="mt-1 space-y-1.5 max-h-[40dvh] overflow-y-auto font-mono break-words">
        {log.map((e) => (
          <li key={e.id} className={e.error ? "text-goal" : e.kind === "you" || e.kind === "milkman" ? "text-ink" : "text-ink-dim"}>
            <span className="text-ink-faint">
              {new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })} {who[e.kind]}:
            </span>{" "}
            {e.text}
            {e.detail && <div className="pl-3 text-ink-faint">→ {e.detail}</div>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function MilkmanLive({
  onLeave,
  pending,
  onTranscripts,
}: {
  onLeave: () => void;
  pending: string | null;
  onTranscripts?: (entries: LogEntry[]) => void;
}) {
  const { state, audioTrack, agentTranscriptions } = useVoiceAssistant();
  const room = useRoomContext();
  const transcripts = useTranscriptions();
  useEffect(() => {
    onTranscripts?.(transcripts.map((t) => transcriptEntry(t, room.localParticipant.identity)));
  }, [transcripts, onTranscripts, room]);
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
    <>
      <div className="eyebrow text-[11px] text-ink-faint">{label}</div>
      <StartAudio
        label="Tap to hear the Milkman"
        className="w-full min-h-[44px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-lg"
      />
      <div className="flex items-center gap-3">
        <BarVisualizer state={state} trackRef={audioTrack} barCount={5} options={{ minHeight: 15, maxHeight: 100 }} className="milkman-meter shrink-0" aria-hidden />
        <p aria-live="polite" className="text-[15px] text-ink min-h-[44px] flex-1">
          {caption || <span className="text-ink-faint">Try “check the standings” or “mark me out”</span>}
        </p>
      </div>
      {pending && (
        <p role="status" className="text-[13px] text-ice border-t border-rule pt-2 break-words">
          Waiting for your “yes”: {pending}
        </p>
      )}
      <button
        type="button"
        onClick={onLeave}
        className="w-full min-h-[48px] rounded-lg border border-rule-strong font-semibold text-[14px] text-ink hover:border-ink-dim"
      >
        End
      </button>
    </>
  );
}
