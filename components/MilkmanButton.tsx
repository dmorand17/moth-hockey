"use client";

// The Milkman: a floating, voice-only assistant for signed-in users.
// The pill (the app's one floating action) opens a panel with an intro; "Start a conversation" (or a tapped example)
// starts a short session (mic on, agent greets, turn detection on the agent side).
// While live, the header shows the agent's bars and the body reads like a chat;
// there's no text input. The agent ends the session when you say bye, after 30 s
// without activity, or at a 3 minute cap; the panel warns before either, and the
// tab's own timers are a backstop.
// Docs: https://docs.livekit.io/reference/components/react/hook/usevoiceassistant/
//       https://docs.livekit.io/frontends/agents-ui/audio-visualizer/prebuilt/

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Room, RoomEvent, type RpcInvocationData } from "livekit-client";
import {
  RoomAudioRenderer,
  RoomContext,
  StartAudio,
  useRoomContext,
  useTranscriptions,
  useVoiceAssistant,
} from "@livekit/components-react";
import { AgentAudioVisualizerBar } from "@/components/agents-ui/agent-audio-visualizer-bar";
import { MILKMAN_IDLE_MS, MILKMAN_MAX_MS } from "@/lib/milkman/config";
import { createMilkmanRpc } from "@/lib/milkman/rpc-handlers";
import { MILKMAN_RPC } from "@/lib/milkman/rpc";
import { milkmanIntro } from "@/lib/milkman/intro";
import {
  MILKMAN_LOG_TOPIC,
  chatItems,
  mergeLog,
  rpcEntry,
  stepResult,
  toolEntries,
  transcriptEntry,
  type LogEntry,
} from "@/lib/milkman/log";
import { activeCheckIn } from "@/lib/milkman/checkin-registry";
import { END_ATTRIBUTE, doneLine, endedMessage, type EndReason } from "@/lib/milkman/ended";
import { startErrorMessage } from "@/lib/milkman/mic-error";
import { pillVisible } from "@/lib/scroll-header";
import { callWarning } from "@/lib/milkman/countdown";
import { listMyUpcomingGames, preflightBoardPost } from "@/app/milkman-actions";
import { setAvailability } from "@/app/account/actions";
import { createPost } from "@/app/post-actions";
import "./milkman.css";

type Status = "idle" | "connecting" | "live" | "error";
type Clock = () => { startedAt: number; lastActivity: number };

/** Dispatch on window to open the Milkman panel from elsewhere (the phone More sheet). */
export const MILKMAN_OPEN_EVENT = "moth:milkman-open";
/** Dispatched when the phone More sheet opens, so the panel steps aside for it. */
export const MORE_OPEN_EVENT = "moth:more-open";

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
  // After a session: why it ended and what it changed (null while live or before the first one).
  const [ended, setEnded] = useState<{ message: string; done: string[] } | null>(null);
  // Once the Milkman opens a page, the call shrinks so the page shows.
  const [compact, setCompact] = useState(false);
  const [muted, setMuted] = useState(false);
  // A tapped example, said for you once the Milkman has greeted.
  const [firstAsk, setFirstAsk] = useState<string | null>(null);
  // Scrolling down the page hides the pill; scrolling up, the top or the bottom brings it back.
  const [away, setAway] = useState(false);
  const doneRef = useRef<string[]>([]);
  const router = useRouter();
  const roomRef = useRef<Room | null>(null);
  // Each join gets a number; leave() moves it on, so a cancelled join stops at its next step.
  const attempt = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clockRef = useRef({ startedAt: 0, lastActivity: 0 });
  const clock = useCallback<Clock>(() => clockRef.current, []);

  const clearTimers = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (capTimer.current) clearTimeout(capTimer.current);
    idleTimer.current = capTimer.current = null;
  };

  // `reason` says why (lib/milkman/ended.ts); null hangs up without a message.
  const leave = useCallback(async (reason: EndReason | null = null) => {
    attempt.current += 1;
    clearTimers();
    const current = roomRef.current;
    roomRef.current = null;
    if (current && reason !== null) setEnded({ message: endedMessage(reason), done: doneRef.current });
    setRoom(null);
    setPendingLabel(null);
    setStatus("idle");
    if (current) await current.disconnect();
  }, []);

  // Called whenever the agent or the person is talking; restarts the idle clock.
  const bumpIdle = useCallback(() => {
    clockRef.current.lastActivity = Date.now();
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => void leave("idle"), MILKMAN_IDLE_MS);
  }, [leave]);

  const join = useCallback(
    async (ask: string | null = null) => {
      const mine = ++attempt.current;
      const cancelled = () => attempt.current !== mine;
      setError(null);
      setLog([]);
      setEnded(null);
      setCompact(false);
      setMuted(false);
      setFirstAsk(ask);
      doneRef.current = [];
      setStatus("connecting");
      try {
        const res = await fetch("/api/milkman/token", { method: "POST" });
        if (cancelled()) return;
        if (res.status === 401) throw new Error("Sign in to ask the Milkman.");
        if (res.status === 429) throw new Error("You've asked a lot. Try again in a few minutes.");
        if (!res.ok) throw new Error("The Milkman is unavailable right now.");
        const body = (await res.json()) as { serverUrl: string; token: string; playerId: string | null };
        if (cancelled()) return;

        const next = new Room({ audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        roomRef.current = next;
        // The agent sets its end reason as an attribute just before it leaves.
        const agentReason = () => [...next.remoteParticipants.values()].find((p) => p.isAgent)?.attributes[END_ATTRIBUTE];
        next.on(RoomEvent.Disconnected, () => {
          if (roomRef.current === next) void leave(agentReason() ?? "connection");
        });
        // Agent left (bye, idle, hard cap) -> back to the intro, saying why.
        next.on(RoomEvent.ParticipantDisconnected, (p) => {
          if (p.isAgent && roomRef.current === next) void leave(p.attributes[END_ATTRIBUTE]);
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
            const done = doneLine(method, reply);
            if (done) doneRef.current = [...doneRef.current, done];
            if (method === MILKMAN_RPC.navigate && reply.ok) setCompact(true);
            addLog([rpcEntry(crypto.randomUUID(), Date.now(), method, data.payload, reply)]);
            return JSON.stringify(reply);
          });
        }

        // What the agent's tools were called with and returned (see lib/milkman/log.ts).
        next.registerTextStreamHandler(MILKMAN_LOG_TOPIC, async (reader) => {
          addLog(toolEntries(await reader.readAll(), reader.info.id, reader.info.timestamp));
        });

        // leave() (Cancel, End call, or the live screen hanging up) may run during any
        // await: stop rather than open a mic nobody can see.
        const left = () => roomRef.current !== next;
        await next.connect(body.serverUrl, body.token);
        if (left()) return void (await next.disconnect());
        await next.startAudio();
        await next.localParticipant.setMicrophoneEnabled(true);
        if (left()) return void (await next.disconnect());

        setRoom(next);
        setStatus("live");
        clockRef.current.startedAt = Date.now();
        bumpIdle();
        capTimer.current = setTimeout(() => void leave("max duration"), MILKMAN_MAX_MS);
      } catch (e) {
        if (cancelled()) return;
        await leave();
        setError(startErrorMessage(e));
        setStatus("error");
      }
    },
    [addLog, bumpIdle, leave, router],
  );

  const toggleMute = useCallback(async () => {
    const current = roomRef.current;
    if (!current) return;
    await current.localParticipant.setMicrophoneEnabled(muted);
    setMuted(!muted);
  }, [muted]);

  useEffect(() => () => void leave(), [leave]);
  // The live scoring screen (HideChrome) hides this button; hang up rather than
  // keep a hidden mic open next to the voice scorekeeper.
  useEffect(() => {
    const onImmersive = () => void leave();
    window.addEventListener("moth:immersive", onImmersive);
    return () => window.removeEventListener("moth:immersive", onImmersive);
  }, [leave]);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(MILKMAN_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(MILKMAN_OPEN_EVENT, onOpen);
  }, []);
  // See pillVisible (lib/scroll-header.ts): no coming back on a pause, so the
  // pill doesn't land on the numbers someone stopped to read.
  useEffect(() => {
    let prevY = window.scrollY;
    let visible = true;
    const onScroll = () => {
      const y = window.scrollY;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      const next = pillVisible(prevY, y, visible, maxY);
      prevY = y;
      if (next === visible) return;
      visible = next;
      setAway(!next);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const live = Boolean(room && status === "live");
  const collapse = () => {
    setOpen(false);
    // The end-of-call note has been seen; don't show it again next time.
    if (!live) setEnded(null);
    requestAnimationFrame(() => pillRef.current?.focus());
  };
  // Out of a call, a tap anywhere outside the panel closes it. During a call it
  // stays open so the person can use the pages behind it.
  useEffect(() => {
    if (!open || live || status === "connecting") return;
    const onDown = (e: PointerEvent) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      setEnded(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, live, status]);
  // The phone More sheet opens over everything: collapse to the pill first.
  useEffect(() => {
    const onMore = () => setOpen(false);
    window.addEventListener(MORE_OPEN_EVENT, onMore);
    return () => window.removeEventListener(MORE_OPEN_EVENT, onMore);
  }, []);
  // Focus moves into the panel when it opens. It isn't modal: the Milkman opens
  // pages behind it, and the person can keep using them.
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);
  // On a phone the sheet can be swiped down from its header to collapse it.
  const swipeFrom = useRef<number | null>(null);

  const tappable = intro.items.filter((item) => item.tap);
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
      data-compact={live && compact ? "" : undefined}
      className="milkman-panel bg-board-2 border border-rule-strong flex flex-col"
    >
      <header
        onTouchStart={(e) => (swipeFrom.current = e.touches[0].clientY)}
        onTouchEnd={(e) => {
          if (swipeFrom.current !== null && e.changedTouches[0].clientY - swipeFrom.current > 60) collapse();
          swipeFrom.current = null;
        }}
        className="relative flex items-center gap-3 p-3 border-b border-rule shrink-0"
      >
        <span className="milkman-handle absolute top-1.5 left-1/2 -translate-x-1/2 h-1 w-9 rounded-full bg-rule-strong" aria-hidden />
        <span className="grid place-items-center h-10 w-10 rounded-full bg-ice/15 text-ice shrink-0" aria-hidden>
          {live ? <HeaderBars /> : <CartonIcon className="h-6 w-6" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-semibold text-[16px] leading-tight">
            The Milkman
          </h2>
          <p className="text-[12px] text-ink-dim inline-flex items-center gap-1.5">
            {(live || status === "connecting") && (
              <span className={`h-2 w-2 rounded-full ${live ? "bg-ice motion-safe:animate-pulse" : "bg-gold"}`} aria-hidden />
            )}
            {live ? <LiveStatus muted={muted} /> : status === "connecting" ? "Connecting…" : "Voice · up to 3 minutes"}
          </p>
        </div>
        {live && (
          <button
            type="button"
            onClick={() => setCompact(!compact)}
            aria-label={compact ? "Show the whole conversation" : "Shrink so the page shows"}
            className="grid place-items-center h-11 w-11 text-ink-dim hover:text-ink shrink-0"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-5 w-5">
              {compact ? <path d="M8 4l4-3 4 3M8 20l4 3 4-3M12 1v22" /> : <path d="M8 9l4 3 4-3M8 15l4-3 4 3" />}
            </svg>
          </button>
        )}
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
      {live ? (
        <MilkmanLive
          onLeave={() => void leave("you")}
          pending={pendingLabel}
          log={log}
          showTools={showLog}
          onLog={addLog}
          firstAsk={firstAsk}
          examples={intro.items.map((item) => item.example)}
          muted={muted}
          onMute={() => void toggleMute()}
          clock={clock}
        />
      ) : (
        <div className="p-3 space-y-3 overflow-y-auto overscroll-contain">
          {ended && (
            <div role="status" className="border border-rule rounded-lg px-3 py-2.5 space-y-1.5">
              <p className="text-[14px] font-semibold text-ink">{ended.message}</p>
              {ended.done.length > 0 ? (
                <ul className="text-[13px] text-ink-dim space-y-1">
                  {ended.done.map((line, i) => (
                    <li key={i} className="flex gap-2">
                      <CheckIcon />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-faint">Nothing was changed.</p>
              )}
            </div>
          )}
          <div className="milkman-bubble bg-board-3 border border-rule rounded-lg rounded-tl-[4px] px-3 py-2.5 space-y-1.5 text-[14px] leading-snug text-ink text-pretty">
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
            <p role="alert" className="text-[13px] text-loss text-pretty">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => void join()}
            disabled={status === "connecting"}
            className={`w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-md bg-ice text-board font-semibold text-[14px] tracking-[0.08em] uppercase hover:brightness-110 disabled:opacity-70 ${status === "connecting" ? "motion-safe:animate-pulse" : ""}`}
          >
            <MicIcon className="h-5 w-5" />
            {status === "connecting" ? "Connecting…" : ended ? "Start again" : "Start a conversation"}
          </button>
          {status === "connecting" ? (
            <button
              type="button"
              onClick={() => void leave()}
              className="w-full min-h-[44px] rounded-md text-ink-dim font-semibold text-[13px] tracking-[0.08em] uppercase hover:text-ink"
            >
              Cancel
            </button>
          ) : (
            <>
              <p className="text-[12px] text-ink-faint text-center">Uses your microphone. Or tap a question to start with it:</p>
              <div className="flex flex-wrap gap-2">
                {tappable.map((item) => (
                  <button
                    key={item.example}
                    type="button"
                    onClick={() => void join(item.example)}
                    aria-label={`Start with this question: ${item.example}`}
                    className="min-h-[44px] pl-3 pr-3.5 inline-flex items-center gap-1.5 rounded-md border border-ice/40 text-ice text-[13px] hover:border-ice"
                  >
                    <MicIcon className="h-4 w-4 shrink-0" />
                    “{item.example}”
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="border-t border-rule pt-3 text-[13px] text-ink-faint text-pretty">
            Ends when you say bye, after 30 seconds of quiet, or at 3 minutes.
          </p>
        </div>
      )}
    </section>
  );

  // The pill: a pending yes takes over (gold), then a live call. It steps aside while
  // the page scrolls down, but never during a call.
  const confirming = Boolean(pendingLabel && live);
  const hidden = away && !live && status !== "connecting";
  const content = (
    <div className={`milkman-root ${open ? "milkman-open" : ""}`} data-away={!open && hidden ? "" : undefined}>
      {open ? (
        panel
      ) : (
        <button
          ref={pillRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className={`inline-flex items-center justify-center gap-2 h-12 pl-3.5 pr-4 rounded-full ring-2 ring-board font-bold text-[15px] text-board hover:brightness-110 ${
            confirming ? "bg-gold" : "bg-ice"
          }`}
        >
          <CartonIcon className="h-6 w-6" />
          {confirming ? (
            <>
              <span className="h-2 w-2 rounded-full bg-board motion-safe:animate-pulse" aria-hidden />
              Confirm?
            </>
          ) : live ? (
            <>
              <span className="h-2 w-2 rounded-full bg-board motion-safe:animate-pulse" aria-hidden />
              On the line
            </>
          ) : (
            "Milkman"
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

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-4 w-4 mt-px shrink-0 text-win">
      <path d="M5 12.5l4.5 4.5L19 7" />
    </svg>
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

function MicOffIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M9 9V6a3 3 0 0 1 5.9-.8M15 11v0a3 3 0 0 1-4.5 2.6M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18" />
    </svg>
  );
}

/** Milk carton, three-quarter view: top fin, gable roof, front and side panels, a drop on the front. The Milkman's one icon. */
export function CartonIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M9 2h6v2H9z" />
      <path d="M6 10l3-6h6l3 6v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z" />
      <path d="M15 4l-3 6v11M6 10h12" />
      <path d="M9 13.2c-.9 1.1-1.4 1.9-1.4 2.5a1.4 1.4 0 0 0 2.8 0c0-.6-.5-1.4-1.4-2.5z" />
    </svg>
  );
}

// The agent's bars, small, in the header's avatar circle.
function HeaderBars() {
  const { state, audioTrack } = useVoiceAssistant();
  return <AgentAudioVisualizerBar size="icon" barCount={3} state={state} audioTrack={audioTrack} className="text-ice" aria-hidden />;
}

// Admin-only: a run of agent tool calls and tab requests, folded to one line between
// messages. A dot per step (gold for an agent tool, blue for a tab request, red when
// it failed); tap to see each step, and tap a step for its whole result.
function StepsLine({ steps }: { steps: LogEntry[] }) {
  const failed = steps.filter((s) => s.error).length;
  return (
    <li>
      <details className="group">
        <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer min-h-[44px] inline-flex items-center gap-2 rounded-md px-1.5 -mx-1.5 text-[12px] text-ink-faint hover:text-ink-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-ice">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-3 w-3 transition-transform duration-150 group-open:rotate-90">
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="flex items-center gap-1" aria-hidden>
            {steps.slice(0, 8).map((s) => (
              <span key={s.id} className={`h-1.5 w-1.5 rounded-full ${stepDot(s)}`} />
            ))}
            {steps.length > 8 && <span>+{steps.length - 8}</span>}
          </span>
          <span>
            {steps.length} {steps.length === 1 ? "step" : "steps"}
            {failed > 0 && <span className="text-loss"> · {failed} failed</span>}
          </span>
        </summary>
        <ol className="mt-1 mb-1 ml-[5px] pl-3 border-l border-rule space-y-1">
          {steps.map((s) => (
            <StepRow key={s.id} step={s} />
          ))}
        </ol>
      </details>
    </li>
  );
}

const stepDot = (s: LogEntry) => (s.error ? "bg-loss" : s.kind === "tool" ? "bg-gold" : "bg-ice");

function StepRow({ step }: { step: LogEntry }) {
  const [whole, setWhole] = useState(false);
  const result = stepResult(step);
  return (
    <li>
      <button
        type="button"
        onClick={() => setWhole(!whole)}
        aria-expanded={whole}
        className="flex gap-2 w-full min-h-[36px] py-1 text-left text-[12px] leading-snug"
      >
        <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${stepDot(step)}`} aria-hidden />
        <span className="min-w-0">
          <span className="sr-only">{step.kind === "tool" ? "Agent tool" : "Tab request"}: </span>
          <span className="font-mono text-ink-dim break-words">{step.text.replace(/^milkman\./, "")}</span>
          {result && (
            <span className={`block break-words ${whole ? "" : "line-clamp-2"} ${step.error ? "text-loss" : "text-ink-faint"}`}>{result}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function LiveStatus({ muted }: { muted: boolean }) {
  const { state } = useVoiceAssistant();
  if (muted) return <span>Muted</span>;
  const label = { speaking: "Speaking", thinking: "Thinking", listening: "Listening" }[state as string];
  return <span>{label ?? "On the line"}</span>;
}

// Before the call ends on its own: a quiet countdown (the agent's 30 s of quiet, or its 3 minutes).
function CallWarningLine({ clock }: { clock: Clock }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const warning = callWarning({ now, ...clock() });
  if (!warning) return null;
  return (
    <p role="status" className="text-[13px] text-gold text-pretty">
      {warning.kind === "idle"
        ? `Still there? Say something, or the call ends in ${warning.seconds}s.`
        : `${warning.seconds}s left in this call.`}
    </p>
  );
}

// A pending write, with Yes and Cancel buttons. Keyed by the pending text, so a new
// one starts fresh; after a tap both buttons wait for the Milkman to answer.
function PendingConfirm({ pending, answer }: { pending: string; answer: (text: string) => void }) {
  const [sent, setSent] = useState(false);
  const tap = (text: string) => {
    setSent(true);
    answer(text);
  };
  return (
    <div role="status" className="space-y-2">
      <p className="text-[14px] text-ink break-words text-pretty">
        <span className="font-semibold text-ice">{sent ? "Sent. Waiting for the Milkman:" : "Waiting for your yes:"}</span> {pending}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={sent}
          onClick={() => tap("Yes.")}
          className="min-h-[48px] rounded-md bg-ice text-board font-semibold text-[13px] tracking-[0.08em] uppercase disabled:opacity-60"
        >
          Yes, do it
        </button>
        <button
          type="button"
          disabled={sent}
          onClick={() => tap("Cancel that.")}
          className="min-h-[48px] rounded-md border border-rule-strong text-ink font-semibold text-[13px] tracking-[0.08em] uppercase disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// The live call, laid out like a chat: the conversation (your words in bubbles on the
// right, the Milkman's as plain text), then a countdown when the call is about to end,
// a reminder of what to say, any pending yes, and Mute / END CALL at the bottom.
// Admins also see the agent's tool calls and its requests to this tab, folded.
// Yes, Cancel and a tapped example are sent as typed chat, so the agent handles them
// through its usual path.
function MilkmanLive({
  onLeave,
  pending,
  log,
  showTools,
  onLog,
  firstAsk,
  examples,
  muted,
  onMute,
  clock,
}: {
  onLeave: () => void;
  pending: string | null;
  log: LogEntry[];
  showTools: boolean;
  onLog: (entries: LogEntry[]) => void;
  firstAsk: string | null;
  examples: string[];
  muted: boolean;
  onMute: () => void;
  clock: Clock;
}) {
  const { state } = useVoiceAssistant();
  const room = useRoomContext();
  const transcripts = useTranscriptions();
  useEffect(() => {
    onLog(transcripts.map((t) => transcriptEntry(t, room.localParticipant.identity)));
  }, [transcripts, onLog, room]);

  const answer = useCallback(
    (text: string) => {
      onLog([{ id: crypto.randomUUID(), at: Date.now(), kind: "you", text }]);
      void room.localParticipant.sendText(text, { topic: "lk.chat" });
    },
    [onLog, room],
  );
  // A tapped example is asked once the Milkman has greeted and is listening.
  const asked = useRef(false);
  useEffect(() => {
    if (firstAsk && !asked.current && state === "listening") {
      asked.current = true;
      answer(firstAsk);
    }
  }, [firstAsk, state, answer]);

  const lines = log.filter((e) => showTools || e.kind === "you" || e.kind === "milkman");
  const lastYou = lines.findLast((e) => e.kind === "you")?.id;
  const youCount = lines.filter((e) => e.kind === "you").length;
  // Stay at the newest line only while you're already there, so reading back isn't interrupted.
  const atEnd = useRef(true);
  const endRef = useRef<HTMLLIElement>(null);
  const lastText = lines.at(-1)?.text;
  useEffect(() => {
    if (atEnd.current) endRef.current?.scrollIntoView({ block: "end" });
  }, [lines.length, lastText]);

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <ol
        className="milkman-chat flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {lines.length === 0 && <li className="text-[13px] text-ink-faint">Go ahead. Try “check the standings” or “mark me out”.</li>}
        {chatItems(lines).map((e) =>
          e.kind === "you" ? (
            <li key={e.id} className="flex flex-col items-end gap-1">
              <span className="max-w-[85%] rounded-2xl rounded-br-[4px] bg-board-3 border border-rule px-3 py-2 text-[13px] text-ink leading-snug">
                <span className="sr-only">You: </span>
                {e.text}
              </span>
              {e.id === lastYou && <span className="text-[12px] text-ink-faint">What the Milkman heard. Wrong? Just say it again.</span>}
            </li>
          ) : e.kind === "milkman" ? (
            <li key={e.id} className="text-[13px] text-ink leading-relaxed">
              <span className="sr-only">Milkman: </span>
              {e.text}
            </li>
          ) : (
            e.kind === "steps" && <StepsLine key={e.id} steps={e.steps} />
          ),
        )}
        <li ref={endRef} aria-hidden />
      </ol>
      <div className="shrink-0 border-t border-rule p-3 space-y-3">
        <CallWarningLine clock={clock} />
        {!pending && state === "listening" && lines.length > 0 && examples.length > 0 && (
          <p className="milkman-hint text-[12px] text-ink-faint">Try “{examples[youCount % examples.length]}”</p>
        )}
        {pending && <PendingConfirm key={pending} pending={pending} answer={answer} />}
        <StartAudio
          label="Tap to hear the Milkman"
          className="w-full min-h-[44px] font-semibold text-[13px] tracking-[0.08em] uppercase border bg-board-3 text-ice border-ice/40 rounded-md"
        />
        <div className={`grid grid-cols-[48px_1fr] gap-2 ${pending ? "pt-3 border-t border-rule" : ""}`}>
          <button
            type="button"
            onClick={onMute}
            aria-pressed={muted}
            aria-label={muted ? "Unmute your microphone" : "Mute your microphone"}
            className={`grid place-items-center h-12 w-12 rounded-md border ${muted ? "border-gold/60 bg-gold/10 text-gold" : "border-rule-strong text-ink-dim hover:text-ink"}`}
          >
            {muted ? <MicOffIcon className="h-5 w-5" /> : <MicIcon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-md bg-loss/15 text-loss font-semibold text-[13px] tracking-[0.08em] uppercase hover:bg-loss/25"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-4 w-4">
              <path d="M10.7 13.3a13 13 0 0 1-2.6-3.7L10 8l-2-5H4a2 2 0 0 0-2 2 17 17 0 0 0 4.6 10.4M3 21L21 3M13.5 16.1c1 .6 2 1.1 3.1 1.4L18 16l5 2v4a2 2 0 0 1-2 2 17 17 0 0 1-6.1-1.4" />
            </svg>
            End call
          </button>
        </div>
      </div>
    </div>
  );
}
