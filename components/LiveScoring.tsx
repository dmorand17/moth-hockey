"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  adjustShootoutTally,
  advancePeriod,
  editEvent,
  finalizeGame,
  recordGoal,
  recordPenalty,
  revertPeriod,
  setClock,
  undoEvent,
  type EditPayload,
  addToLineup,
  createNewSub,
  removeFromLineup,
} from "@/app/score/[gameId]/actions";
import { PENALTY_TYPES, type PenaltyType } from "@/app/score/[gameId]/penalty-types";
import { formatClock, formatPeriod, maskClockInput } from "@/lib/format";
import { VoiceControl } from "@/components/VoiceControl";
import { LineupEditor } from "@/components/LineupSheet";
import type { ActionResult } from "@/lib/action-result";
import type { VoiceContext, VoiceDeps } from "@/lib/voice/commands";

const CLOCK_RE = /^(\d{1,2}):([0-5]?\d)$/;

// Team colors span near-black (#1f2937) to near-white (#e5e7eb), so text laid on
// a solid team color picks whichever of ink or board contrasts more with it.
// A fixed luminance cutoff got mid-tones wrong: white on #4aa8ff is 2.3:1.
function luminanceOf(hex: string): number {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const INK_HEX = "#f4f6f8"; // --ink
const BOARD_HEX = "#0b0d10"; // --board

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function readableOn(hex: string): string {
  const bg = luminanceOf(hex);
  return contrast(bg, luminanceOf(BOARD_HEX)) > contrast(bg, luminanceOf(INK_HEX))
    ? "var(--board)"
    : "var(--ink)";
}

type Position = "forward" | "defense" | "goalie";

type RosterPlayer = { id: string; name: string; position: Position; isSub: boolean; number?: number | null };

type Team = { id: string; name: string; color: string };

type EventRow = {
  id: string;
  type: "goal" | "penalty";
  team_id: string;
  period: number;
  clock_seconds: number;
  scorer_id: string | null;
  scorer_name: string | null;
  assist1_id: string | null;
  assist1_name: string | null;
  assist2_id: string | null;
  assist2_name: string | null;
  penalty_type: string | null;
  penalty_type_other: string | null;
  penalty_shot_result: "goal" | "saved" | null;
  shooter_id: string | null;
  shooter_name: string | null;
};

type Game = {
  id: string;
  homeTeam: Team;
  awayTeam: Team;
  homeScore: number;
  awayScore: number;
  period: number;
  clockSeconds: number;
  /** A regulation period's full length; 0 if unknown. */
  periodSeconds?: number;
  shootoutHomeGoals: number;
  shootoutAwayGoals: number;
};

type Props = {
  game: Game;
  homeRoster: RosterPlayer[];
  awayRoster: RosterPlayer[];
  events: EventRow[];
  /** Show push-to-talk voice scorekeeping (NEXT_PUBLIC_VOICE_SCOREKEEPER=1). */
  voiceEnabled?: boolean;
  /** Every league player, to add a sub by name or by voice. */
  leaguePlayers: { id: string; name: string }[];
  /** Season-roster players not in this game's lineup. */
  homeBench: RosterPlayer[];
  awayBench: RosterPlayer[];
  /** The top row's left side (back link, help); "Edit lineup" sits on its right. */
  header?: React.ReactNode;
};

export function LiveScoring({
  game,
  homeRoster,
  awayRoster,
  homeBench,
  awayBench,
  events,
  voiceEnabled = false,
  leaguePlayers,
  header,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const [sheet, setSheet] = useState<
    | null
    // clockSeconds: the clock when GOAL/PENALTY was tapped. The event is
    // stamped with it, not with the clock after picking players.
    | { kind: "goal"; teamId: string; clockSeconds: number }
    | { kind: "penalty"; teamId: string; clockSeconds: number }
    | { kind: "advance" }
    | { kind: "finalize" }
    | { kind: "clock" }
    | { kind: "eventMenu"; event: EventRow }
    | { kind: "deleteEvent"; event: EventRow }
    | { kind: "editEvent"; event: EventRow }
    | { kind: "revertPeriod" }
    | { kind: "lineup" }
  >(null);

  // Local clock that ticks while running. Source of truth for display only;
  // we persist back to the DB every 10s and on pause/event.
  const [running, setRunning] = useState(false);
  const [displayClock, setDisplayClock] = useState(game.clockSeconds);
  const lastPersistedRef = useRef(game.clockSeconds);

  // Used by the visibilitychange handler to read current running state
  // without adding it to that effect's deps.
  const runningRef = useRef(false);
  useEffect(() => { runningRef.current = running; }, [running]);

  // localStorage key scoped to this game for screen-off recovery.
  const clockKey = `sk_clock_${game.id}`;

  // Resync to the server whenever the period changes or the server clock moves.
  // Keying on the period matters: every regulation period seeds the same length,
  // so P1→P2 leaves `clockSeconds` numerically unchanged and a value-only
  // dependency would never fire — the display would keep counting down from the
  // old period and then persist that stale value over the reset.
  const periodRef = useRef(game.period);
  useEffect(() => {
    const periodChanged = periodRef.current !== game.period;
    periodRef.current = game.period;
    // A fresh period starts stopped, at its full length, waiting for puck drop.
    if (periodChanged) setRunning(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDisplayClock(game.clockSeconds);
    lastPersistedRef.current = game.clockSeconds;
  }, [game.period, game.clockSeconds]);

  // Tick once per second when running. Persist every 10 ticks (or when
  // we hit 0). This avoids hammering the DB while still keeping the
  // server roughly in sync for a refresh / spectator view.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setDisplayClock((cur) => {
        const next = Math.max(0, cur - 1);
        if (next === 0) setRunning(false);
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  // Save a wall-clock reference when running starts so we can recover if the
  // screen turns off and the interval is throttled/paused by the browser.
  useEffect(() => {
    if (running) {
      localStorage.setItem(clockKey, JSON.stringify({ at: Date.now(), clock: displayClock }));
    } else {
      localStorage.removeItem(clockKey);
    }
  // displayClock excluded: we only want the value at the moment running changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, clockKey]);

  // When the screen comes back on, snap the clock forward by the real elapsed
  // time rather than trusting the (possibly stalled) interval.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !runningRef.current) return;
      const raw = localStorage.getItem(clockKey);
      if (!raw) return;
      const ref = JSON.parse(raw) as { at: number; clock: number };
      const elapsed = Math.floor((Date.now() - ref.at) / 1000);
      const next = Math.max(0, ref.clock - elapsed);
      setDisplayClock(next);
      if (next === 0) setRunning(false);
      localStorage.setItem(clockKey, JSON.stringify({ at: Date.now(), clock: next }));
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [clockKey]);

  // Persist to DB on pause and every 10s while running.
  useEffect(() => {
    const drift = lastPersistedRef.current - displayClock;
    const shouldPersist =
      (!running && drift !== 0) || // user paused; flush
      drift >= 10 ||                // running, 10s elapsed since last persist
      (displayClock === 0 && drift !== 0);
    if (!shouldPersist) return;
    lastPersistedRef.current = displayClock;
    // Fire-and-forget; we don't router.refresh() to avoid disrupting the tick.
    // `period` scopes the write so a tick already in flight when the period
    // changed can't land afterwards and overwrite the new period's reset.
    setClock({ gameId: game.id, clockSeconds: displayClock, period: game.period }).catch(() => {});
  }, [displayClock, running, game.id, game.period]);

  // success: what the toast says. undo: offer Undo for the event the write
  // created, so a wrong save is one tap to take back.
  const run = (
    fn: () => Promise<ActionResult>,
    opts: { success?: string; undo?: boolean } = {},
  ) => {
    setError(null);
    startTransition(async () => {
      // A thrown action (rink Wi-Fi drops, or a deploy mid-game) would
      // otherwise reach the error boundary and replace the live screen.
      let res: ActionResult;
      try {
        res = await fn();
      } catch (e) {
        console.error("score action failed", e);
        res = { ok: false, error: "Couldn't save. Check your signal and tap again." };
      }
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      const text = opts.success ?? res.message ?? "Saved";
      const eventId = res.id;
      if (opts.undo && eventId) {
        toast.success(text, {
          duration: 6000,
          action: {
            label: "Undo",
            onClick: () => run(() => undoEvent({ gameId: game.id, eventId }), { success: "Undone" }),
          },
        });
      } else {
        toast.success(text);
      }
      router.refresh();
    });
  };

  const onToggleRun = () => setRunning((r) => !r);

  // ---- Voice scorekeeping bridge -------------------------------------------
  // The agent's tools run here (components/VoiceControl -> lib/voice/commands),
  // calling the same server actions as the buttons, under this session.
  const displayClockRef = useRef(displayClock);
  useEffect(() => { displayClockRef.current = displayClock; }, [displayClock]);
  // Clock at the moment the talk button was pressed: events are stamped with
  // it, not with the clock a few seconds later when the agent acts.
  const pressClockRef = useRef<number | null>(null);
  const voiceCtxRef = useRef<Omit<VoiceContext, "clockSeconds" | "running"> | null>(null);
  useEffect(() => {
    const toVoice = (r: RosterPlayer[]) =>
      r.map((p) => ({ id: p.id, name: p.name, number: p.number ?? null, position: p.position }));
    voiceCtxRef.current = {
      gameId: game.id,
      home: { id: game.homeTeam.id, name: game.homeTeam.name },
      away: { id: game.awayTeam.id, name: game.awayTeam.name },
      homeRoster: toVoice(homeRoster),
      awayRoster: toVoice(awayRoster),
      homeScore: game.homeScore,
      awayScore: game.awayScore,
      period: game.period,
      events: events.map((e) => ({
        id: e.id,
        type: e.type,
        team_id: e.team_id,
        period: e.period,
        clock_seconds: e.clock_seconds,
        scorer_name: e.scorer_name,
        penalty_type: e.penalty_type,
        penalty_shot_result: e.penalty_shot_result,
      })),
      leaguePlayers,
      homeBench: toVoice(homeBench),
      awayBench: toVoice(awayBench),
    };
    // Fresh server data (an event saved, a new period) ends the command, so
    // drop the frozen clock.
    pressClockRef.current = null;
  }, [game, homeRoster, awayRoster, homeBench, awayBench, events, leaguePlayers]);

  const getVoiceContext = useCallback((): VoiceContext => {
    const base = voiceCtxRef.current!;
    return {
      ...base,
      clockSeconds: pressClockRef.current ?? displayClockRef.current,
      running: runningRef.current,
    };
  }, []);
  const onVoiceTalkStart = useCallback(() => {
    pressClockRef.current = displayClockRef.current;
  }, []);
  const voiceDeps = useMemo<VoiceDeps>(() => {
    const act = async (fn: () => Promise<ActionResult>) => {
      // A thrown action (network drop, or a tab left open across a deploy)
      // becomes an error the agent can read out, not a failed RPC.
      let res: ActionResult;
      try {
        res = await fn();
      } catch (e) {
        console.error("voice action failed", e);
        res = { ok: false, error: "Couldn't save that. Reload the page and try again." };
      }
      if (res.ok) {
        toast.success(res.message ?? "Saved by voice");
        router.refresh();
      } else {
        toast.error(res.error);
      }
      return res;
    };
    return {
      recordGoal: (input) => act(() => recordGoal(input)),
      recordPenalty: (input) => act(() => recordPenalty(input)),
      advancePeriod: (input) => act(() => advancePeriod(input)),
      undoEvent: (input) => act(() => undoEvent(input)),
      setRunning,
      applyClock: (s) => applyClockRef.current(s),
      addToLineup: (input) => act(() => addToLineup(input)),
      removeFromLineup: (input) => act(() => removeFromLineup(input)),
      createPlayer: async (input) => {
        try {
          const res = await createNewSub(input);
          return res.ok ? { ok: true, id: res.player.id } : res;
        } catch (e) {
          console.error("voice createNewSub failed", e);
          return { ok: false, error: "Couldn't add that player. Reload the page and try again." };
        }
      },
      showLineup: () => setSheet({ kind: "lineup" }),
    };
  }, [router]);

  // Apply a new clock value without disturbing whether it's running — a
  // mid-period correction shouldn't force the scorekeeper to restart the clock.
  const applyClock = (next: number) => {
    const clamped = Math.max(0, Math.min(99 * 60, next));
    setDisplayClock(clamped);
    lastPersistedRef.current = clamped;
    if (clamped === 0) setRunning(false);
    run(() => setClock({ gameId: game.id, clockSeconds: clamped, period: game.period }));
  };
  const applyClockRef = useRef(applyClock);
  useEffect(() => {
    applyClockRef.current = applyClock;
  });

  const onRevertPeriod = () => setSheet({ kind: "revertPeriod" });

  // Toast text for a tapped-in goal or penalty: who, when, and the new score.
  const rosterOf = (teamId: string) => (teamId === game.homeTeam.id ? homeRoster : awayRoster);
  const goalToast = (p: {
    teamId: string;
    scorerId: string;
    assist1Id?: string | null;
    assist2Id?: string | null;
    period: number;
    clockSeconds: number;
  }) => {
    const roster = rosterOf(p.teamId);
    const assists = [p.assist1Id, p.assist2Id].filter(Boolean).map((id) => playerLabel(roster, id!));
    const away = game.awayScore + (p.teamId === game.awayTeam.id ? 1 : 0);
    const home = game.homeScore + (p.teamId === game.homeTeam.id ? 1 : 0);
    return [
      `Goal · ${playerLabel(roster, p.scorerId)}`,
      assists.length ? `A: ${assists.join(", ")}` : "Unassisted",
      `${formatPeriod(p.period)} ${formatClock(p.clockSeconds)} · ${away}–${home}`,
    ].join(" · ");
  };
  const penaltyToast = (p: {
    committingTeamId: string;
    offenderId: string;
    penaltyType: PenaltyType;
    penaltyTypeOther?: string | null;
    shotTakerId: string;
    shotResult: "goal" | "saved";
  }) => {
    const shooterTeam = p.committingTeamId === game.homeTeam.id ? game.awayTeam.id : game.homeTeam.id;
    const type = p.penaltyType === "other" ? p.penaltyTypeOther || "Other" : prettyPenalty(p.penaltyType);
    return `Penalty · ${playerLabel(rosterOf(p.committingTeamId), p.offenderId)} · ${type} · PS ${playerLabel(
      rosterOf(shooterTeam),
      p.shotTakerId,
    )} ${p.shotResult === "goal" ? "scored" : "saved"}`;
  };

  const isP3End = game.period === 3;
  const inOT = game.period === 4;
  const inSO = game.period === 5;
  const tied = game.homeScore === game.awayScore;
  const soTied = game.shootoutHomeGoals === game.shootoutAwayGoals;
  const periodOver = displayClock === 0 && !running;
  // Players with a goal, assist, or penalty shot can't come out of the lineup.
  const lockedIds = new Set(
    events.flatMap((e) => [e.scorer_id, e.assist1_id, e.assist2_id, e.shooter_id]).filter((id): id is string => !!id),
  );

  return (
    <div className="space-y-3 pb-3">
      <div className="flex items-center justify-between gap-3 -mt-1">
        {header}
        <button
          type="button"
          onClick={() => setSheet({ kind: "lineup" })}
          className="eyebrow text-[12px] text-ink-faint hover:text-ice min-h-[44px] flex items-center"
        >
          Edit lineup
        </button>
      </div>
      {/* Sticky scoreboard */}
      <ScoreBar
        game={game}
        displayClock={displayClock}
        running={running}
        onToggleRun={onToggleRun}
        onEditClock={() => setSheet({ kind: "clock" })}
        onStepBackPeriod={game.period > 1 ? onRevertPeriod : undefined}
        onStepForwardPeriod={game.period < 5 ? () => setSheet({ kind: "advance" }) : undefined}
        disabled={pending}
      />

      {error && (
        <div className="panel-bare p-3 text-loss text-[13px]">{error}</div>
      )}

      {/* Per-team primary actions, visually bonded to the team scores above.
          In shootout we swap the goal/penalty buttons for tally adjusters. */}
      <div className="grid grid-cols-2 gap-2 -mt-1">
        {inSO ? (
          <>
            <ShootoutTallyColumn
              team={game.awayTeam}
              tally={game.shootoutAwayGoals}
              onAdjust={(delta) =>
                run(() =>
                  adjustShootoutTally({ gameId: game.id, teamId: game.awayTeam.id, delta }),
                )
              }
              disabled={pending}
            />
            <ShootoutTallyColumn
              team={game.homeTeam}
              tally={game.shootoutHomeGoals}
              onAdjust={(delta) =>
                run(() =>
                  adjustShootoutTally({ gameId: game.id, teamId: game.homeTeam.id, delta }),
                )
              }
              disabled={pending}
            />
          </>
        ) : (
          <>
            <TeamActionColumn
              team={game.awayTeam}
              onGoal={() => setSheet({ kind: "goal", teamId: game.awayTeam.id, clockSeconds: displayClock })}
              onPenalty={() =>
                setSheet({ kind: "penalty", teamId: game.awayTeam.id, clockSeconds: displayClock })
              }
              disabled={pending}
            />
            <TeamActionColumn
              team={game.homeTeam}
              onGoal={() => setSheet({ kind: "goal", teamId: game.homeTeam.id, clockSeconds: displayClock })}
              onPenalty={() =>
                setSheet({ kind: "penalty", teamId: game.homeTeam.id, clockSeconds: displayClock })
              }
              disabled={pending}
            />
          </>
        )}
      </div>

      {/* End-of-period / finalize button. Behavior depends on phase:
          - P1, P2: advance to next period
          - P3 + tied: advance to OT
          - P3 + decided: finalize (regulation)
          - OT + decided: finalize (OT)
          - OT + tied: advance to shootout
          - Shootout + tally decided: finalize (shootout)
          - Shootout + tied: disabled, prompts to adjust tallies
          Advancing out of regulation only shows once the clock is stopped at
          0:00, so a stray tap mid-period can't end it. The period stepper's ▶
          still ends a period early. */}
      {(game.period < 3 || (isP3End && tied)) && !periodOver ? null : game.period < 3 ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "advance" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ink border-rule-strong rounded-[2px] hover:border-ink-faint disabled:opacity-50"
        >
          Start Next Period →
        </button>
      ) : isP3End && tied ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "advance" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ink border-rule-strong rounded-[2px] hover:border-ink-faint disabled:opacity-50"
        >
          End regulation → Overtime
        </button>
      ) : isP3End ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "finalize" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[14px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px] hover:border-ice"
        >
          FINALIZE GAME
        </button>
      ) : inOT && tied ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "advance" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[13px] tracking-[0.06em] border bg-board-3 text-ink border-rule-strong rounded-[2px] hover:border-ink-faint disabled:opacity-50"
        >
          OT tied → Shootout
        </button>
      ) : inOT ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "finalize" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[14px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px] hover:border-ice"
        >
          FINALIZE · OT WIN
        </button>
      ) : inSO && !soTied ? (
        <button
          type="button"
          onClick={() => setSheet({ kind: "finalize" })}
          disabled={pending}
          className="w-full min-h-[44px] font-semibold text-[14px] tracking-[0.06em] border bg-board-3 text-ice border-ice/40 rounded-[2px] hover:border-ice"
        >
          FINALIZE · SHOOTOUT WIN
        </button>
      ) : (
        <div className="w-full min-h-[40px] eyebrow text-[12px] text-ink-faint flex items-center justify-center text-center">
          Shootout tied — adjust tallies to finalize
        </div>
      )}

      {voiceEnabled && (
        <VoiceControl
          gameId={game.id}
          getContext={getVoiceContext}
          deps={voiceDeps}
          onTalkStart={onVoiceTalkStart}
          disabled={pending}
          docked={sheet?.kind === "lineup"}
        />
      )}

      {/* Events log */}
      <EventsList
        events={events}
        homeTeam={game.homeTeam}
        awayTeam={game.awayTeam}
        onSelect={(event) => setSheet({ kind: "eventMenu", event })}
        disabled={pending}
      />

      {sheet?.kind === "goal" && (
        <GoalSheet
          game={{ ...game, clockSeconds: sheet.clockSeconds }}
          initialTeamId={sheet.teamId}
          homeRoster={homeRoster}
          awayRoster={awayRoster}
          onCancel={() => setSheet(null)}
          onSubmit={(payload) => {
            setSheet(null);
            run(() => recordGoal({ gameId: game.id, ...payload }), {
              success: goalToast(payload),
              undo: true,
            });
          }}
        />
      )}

      {sheet?.kind === "penalty" && (
        <PenaltySheet
          game={{ ...game, clockSeconds: sheet.clockSeconds }}
          initialTeamId={sheet.teamId}
          homeRoster={homeRoster}
          awayRoster={awayRoster}
          onCancel={() => setSheet(null)}
          onSubmit={(payload) => {
            setSheet(null);
            run(() => recordPenalty({ gameId: game.id, ...payload }), {
              success: penaltyToast(payload),
              undo: true,
            });
          }}
        />
      )}

      {sheet?.kind === "advance" && (
        <AdvanceSheet
          game={game}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            setSheet(null);
            run(() => advancePeriod({ gameId: game.id }));
          }}
        />
      )}

      {sheet?.kind === "finalize" && (
        <FinalizeSheet
          game={game}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            setSheet(null);
            run(() => finalizeGame({ gameId: game.id }));
          }}
        />
      )}

      {sheet?.kind === "clock" && (
        <ClockSheet
          clockSeconds={displayClock}
          running={running}
          onCancel={() => setSheet(null)}
          onApply={(next) => {
            setSheet(null);
            applyClock(next);
          }}
        />
      )}

      {sheet?.kind === "lineup" && (
        <Sheet title="LINEUP" subtitle="Changes save right away" cancelLabel="Done" onCancel={() => setSheet(null)}>
          <LineupEditor
            gameId={game.id}
            away={{ team: game.awayTeam, lineup: awayRoster, bench: awayBench }}
            home={{ team: game.homeTeam, lineup: homeRoster, bench: homeBench }}
            lockedIds={lockedIds}
            addable={leaguePlayers}
          />
        </Sheet>
      )}

      {sheet?.kind === "eventMenu" && (
        <Sheet
          title={eventTitle(sheet.event)}
          subtitle={eventDetail(sheet.event, game)}
          onCancel={() => setSheet(null)}
        >
          {/* Delete sits above Edit, away from the thumb, and is outlined:
              it only opens a confirmation. */}
          <button
            type="button"
            onClick={() => setSheet({ kind: "deleteEvent", event: sheet.event })}
            className="w-full min-h-[48px] font-semibold text-[15px] rounded-[2px] border border-rule text-loss hover:border-loss/60"
          >
            Delete {sheet.event.type === "goal" ? "goal" : "penalty"}…
          </button>
          <button
            type="button"
            onClick={() => setSheet({ kind: "editEvent", event: sheet.event })}
            className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border bg-board-3 text-ice border-ice/40 hover:border-ice"
          >
            EDIT
          </button>
        </Sheet>
      )}

      {sheet?.kind === "deleteEvent" && (
        <DeleteEventSheet
          event={sheet.event}
          game={game}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            const eventId = sheet.event.id;
            setSheet(null);
            run(() => undoEvent({ gameId: game.id, eventId }), { success: "Deleted" });
          }}
        />
      )}

      {sheet?.kind === "revertPeriod" && (
        <Sheet title={`Back to ${formatPeriod(game.period - 1)}?`} onCancel={() => setSheet(null)}>
          <p className="text-[15px] text-ink-dim">
            The clock resets for {formatPeriod(game.period - 1)}.
            {(() => {
              const stuck = events.filter((e) => e.period === game.period).length;
              return stuck
                ? ` ${stuck} event${stuck === 1 ? "" : "s"} recorded in ${formatPeriod(game.period)} will stay there.`
                : "";
            })()}
          </p>
          <button
            type="button"
            onClick={() => {
              setSheet(null);
              run(() => revertPeriod({ gameId: game.id }), {
                success: `Back to ${formatPeriod(game.period - 1)}`,
              });
            }}
            className="w-full min-h-[48px] font-semibold text-[15px] rounded-[2px] border border-rule-strong text-ink hover:border-ice"
          >
            Go back to {formatPeriod(game.period - 1)}
          </button>
          <button
            type="button"
            onClick={() => setSheet(null)}
            className="w-full min-h-[52px] font-semibold text-[16px] rounded-[2px] border bg-board-3 text-ink-dim border-rule hover:text-ink"
          >
            Stay in {formatPeriod(game.period)}
          </button>
        </Sheet>
      )}

      {sheet?.kind === "editEvent" && (
        <EditEventSheet
          game={game}
          event={sheet.event}
          homeRoster={homeRoster}
          awayRoster={awayRoster}
          onCancel={() => setSheet(null)}
          onSubmit={(payload) => {
            const eventId = sheet.event.id;
            setSheet(null);
            run(() => editEvent({ gameId: game.id, eventId, ...payload }));
          }}
        />
      )}
    </div>
  );
}

function ScoreBar({
  game,
  displayClock,
  running,
  onToggleRun,
  onEditClock,
  onStepBackPeriod,
  onStepForwardPeriod,
  disabled,
}: {
  game: Game;
  displayClock: number;
  running: boolean;
  onToggleRun: () => void;
  onEditClock: () => void;
  onStepBackPeriod?: () => void;
  onStepForwardPeriod?: () => void;
  disabled?: boolean;
}) {
  // Before puck drop (P1 at its full length) START is the one thing to do.
  const preGame = !running && game.period === 1 && !!game.periodSeconds && displayClock === game.periodSeconds;
  return (
    <div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 sm:mx-0 before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-board">
      <div className="scoreboard relative overflow-hidden p-3 space-y-2">
        {/* Names get their own row so they don't truncate against the
            period control; the scores and clock sit on one line below. */}
        <div className="relative flex items-center justify-between gap-3">
          <TeamName team={game.awayTeam} align="left" />
          <TeamName team={game.homeTeam} align="right" />
        </div>
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <TeamScore score={game.awayScore} align="left" />
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={onEditClock}
              title="Tap to adjust clock"
              aria-label="Edit clock"
              className="digit text-[44px] leading-none tabular-nums text-ink transition-opacity hover:opacity-80"
            >
              {formatClock(displayClock)}
            </button>
            <PeriodStepper
              period={game.period}
              running={running}
              onBack={onStepBackPeriod}
              onForward={onStepForwardPeriod}
              disabled={disabled}
            />
          </div>
          <TeamScore score={game.homeScore} align="right" />
        </div>

        {/* Full-width run control: the most-tapped button on the page, so it
            gets the whole width rather than a 28px chip between the scores. */}
        <button
          type="button"
          onClick={onToggleRun}
          disabled={game.period >= 5}
          className={`relative w-full min-h-[48px] font-semibold text-[15px] tracking-[0.2em] border rounded-[2px] transition-colors disabled:opacity-40 ${
            running
              ? "bg-goal/20 text-goal border-goal/60 hover:bg-goal/30"
              : preGame
                ? "bg-ice text-board border-ice font-bold hover:brightness-110"
                : "bg-board-3 text-ice border-ice/45 hover:border-ice hover:bg-ice/10"
          }`}
          aria-label={running ? "Pause clock" : "Start clock"}
        >
          {running ? "❚❚  PAUSE" : "▶  START"}
        </button>
      </div>
    </div>
  );
}

function TeamName({ team, align }: { team: Team; align: "left" | "right" }) {
  return (
    <div
      className={`flex items-center gap-2 min-w-0 ${align === "right" ? "flex-row-reverse" : ""}`}
    >
      <span
        aria-hidden
        className="inline-block w-1.5 h-5 rounded-[1px] shrink-0"
        style={{ backgroundColor: team.color }}
      />
      <span className="font-semibold text-[13px] tracking-[0.06em] text-ink truncate uppercase">
        {team.name}
      </span>
    </div>
  );
}

function TeamScore({ score, align }: { score: number; align: "left" | "right" }) {
  return (
    <span
      className={`digit text-[52px] leading-none tabular-nums text-ink ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {score}
    </span>
  );
}

function TeamActionColumn({
  team,
  onGoal,
  onPenalty,
  disabled,
}: {
  team: Team;
  onGoal: () => void;
  onPenalty: () => void;
  disabled?: boolean;
}) {
  const onColor = readableOn(team.color);
  return (
    <TeamPanel team={team}>
      <button
        type="button"
        onClick={onGoal}
        disabled={disabled}
        className="w-full min-h-[72px] font-display text-[23px] tracking-[0.14em] rounded-[2px] border active:scale-[0.99] transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
        style={{
          background: team.color,
          color: onColor,
          borderColor: team.color,
        }}
      >
        GOAL
      </button>
      <button
        type="button"
        onClick={onPenalty}
        disabled={disabled}
        className="w-full min-h-[44px] font-semibold text-[14px] tracking-[0.06em] rounded-[2px] border bg-board/40 active:scale-[0.99] transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
        style={{ color: "var(--ink)", borderColor: `${team.color}66` }}
      >
        PENALTY
      </button>
    </TeamPanel>
  );
}

// Shared chrome for the two per-team action columns: a flat body and a solid
// team-color header band, so each side reads as that team's block at a glance.
function TeamPanel({ team, children }: { team: Team; children: React.ReactNode }) {
  return (
    <div
      className="rounded-[3px] border overflow-hidden"
      style={{
        borderColor: `${team.color}59`,
        background: "var(--board-2)",
      }}
    >
      <div
        className="px-2 py-1 font-semibold text-[12px] tracking-[0.06em] uppercase text-center truncate"
        style={{ background: team.color, color: readableOn(team.color) }}
      >
        {team.name}
      </div>
      <div className="p-1.5 space-y-1.5">{children}</div>
    </div>
  );
}

function ShootoutTallyColumn({
  team,
  tally,
  onAdjust,
  disabled,
}: {
  team: Team;
  tally: number;
  onAdjust: (delta: 1 | -1) => void;
  disabled?: boolean;
}) {
  return (
    <TeamPanel team={team}>
      <div className="flex flex-col items-center gap-1 pt-1">
        <span className="eyebrow text-[12px] text-ink-faint">SO TALLY</span>
        <span
          className="digit text-[44px] leading-none tabular-nums"
          style={{ color: "var(--ink)" }}
        >
          {tally}
        </span>
        <div className="grid grid-cols-2 gap-1.5 w-full">
          <button
            type="button"
            onClick={() => onAdjust(-1)}
            disabled={disabled || tally === 0}
            className="min-h-[44px] font-semibold text-[18px] rounded-[2px] border border-rule text-ink-dim hover:border-rule-strong hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label={`${team.name} shootout minus one`}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => onAdjust(1)}
            disabled={disabled}
            className="min-h-[44px] font-semibold text-[18px] rounded-[2px] border bg-board-2 text-ink border-ice/40 hover:border-ice disabled:opacity-50"
            aria-label={`${team.name} shootout plus one`}
          >
            +
          </button>
        </div>
      </div>
    </TeamPanel>
  );
}

const RECENT_EVENTS = 5;

function EventsList({
  events,
  homeTeam,
  awayTeam,
  onSelect,
  disabled,
}: {
  events: EventRow[];
  homeTeam: Team;
  awayTeam: Team;
  onSelect: (event: EventRow) => void;
  disabled: boolean;
}) {
  // The latest few are what a scorekeeper checks; the full log stays a tap
  // away, so the GOAL buttons aren't far above a long list.
  const [showAll, setShowAll] = useState(false);
  if (events.length === 0) {
    return (
      <div className="border-t border-rule pt-3">
        <div className="flex items-center justify-between">
          <span className="eyebrow text-[12px] text-ink-faint">Events</span>
          <span className="eyebrow text-[12px] text-ink-faint">tap to edit</span>
        </div>
        <p className="eyebrow text-[12px] text-ink-faint text-center py-4">
          No events yet
        </p>
      </div>
    );
  }
  // Score after each goal (or penalty-shot goal), away–home like the
  // scoreboard. Events arrive newest first, so count from the oldest.
  const scoreAfter = new Map<string, string>();
  let away = 0;
  let home = 0;
  for (const e of [...events].reverse()) {
    const scoringTeam =
      e.type === "goal"
        ? e.team_id
        : e.penalty_shot_result === "goal"
          ? e.team_id === homeTeam.id ? awayTeam.id : homeTeam.id
          : null;
    if (!scoringTeam) continue;
    if (scoringTeam === homeTeam.id) home += 1;
    else away += 1;
    scoreAfter.set(e.id, `${away}–${home}`);
  }
  return (
    <div className="space-y-1.5 border-t border-rule pt-3">
      <div className="flex items-center justify-between">
        <span className="eyebrow text-[12px] text-ink-faint">
          Events · {events.length}
        </span>
        <span className="eyebrow text-[12px] text-ink-faint">tap to edit</span>
      </div>
      <ol className="divide-y divide-rule">
        {(showAll ? events : events.slice(0, RECENT_EVENTS)).map((e) => {
          const team = e.team_id === homeTeam.id ? homeTeam : awayTeam;
          const isGoal = e.type === "goal";
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onSelect(e)}
                disabled={disabled}
                className="w-full py-2 px-2 flex items-start gap-3 text-left border-l-[3px] hover:bg-board-2 transition-colors disabled:opacity-50"
                style={{ borderLeftColor: team.color }}
              >
                <div className="flex flex-col items-start min-w-[52px] shrink-0">
                  <span
                    className={`font-semibold text-[13px] tracking-[0.06em] leading-none ${
                      isGoal ? "text-ink" : "text-ink-dim"
                    }`}
                  >
                    {isGoal ? "GOAL" : "PEN"}
                  </span>
                  <span className="digit text-[12px] text-ink-faint mt-1 tabular-nums">
                    {formatPeriod(e.period)} · {formatClock(e.clock_seconds)}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  {isGoal ? (
                    <>
                      <div className="text-[14px] truncate">{e.scorer_name}</div>
                      {(e.assist1_name || e.assist2_name) && (
                        <div className="text-[12px] text-ink-dim truncate">
                          <span className="eyebrow text-[12px] mr-1">A</span>
                          {[e.assist1_name, e.assist2_name].filter(Boolean).join(", ")}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="text-[14px] truncate">
                        {e.scorer_name}{" "}
                        <span className="text-ink-dim">
                          · {e.penalty_type === "other" ? e.penalty_type_other : prettyPenalty(e.penalty_type)}
                        </span>
                      </div>
                      {e.shooter_name && (
                        <div className="text-[12px] text-ink-dim truncate">
                          <span className="eyebrow text-[12px] mr-1">PS</span>
                          {e.shooter_name}{" "}
                          <span
                            className={`font-semibold tracking-[0.06em] ${
                              e.penalty_shot_result === "goal" ? "text-goal" : "text-ice"
                            }`}
                          >
                            · {e.penalty_shot_result === "goal" ? "GOAL" : "SAVED"}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div className="flex flex-col items-end shrink-0 max-w-[110px]">
                  <span className="digit text-[15px] leading-none tabular-nums text-ink">
                    {scoreAfter.get(e.id) ?? ""}
                  </span>
                  <span className="text-[12px] leading-tight text-ink-faint mt-1 truncate max-w-full">
                    {team.name}
                  </span>
                </div>
              </button>
            </li>
          );
        })}
      </ol>
      {events.length > RECENT_EVENTS && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full min-h-[44px] font-semibold text-[14px] text-ink-dim hover:text-ink border border-rule rounded-[2px]"
        >
          {showAll ? "Show recent only" : `Show all ${events.length} events`}
        </button>
      )}
    </div>
  );
}

function prettyPenalty(t: string | null): string {
  if (!t) return "";
  return t
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

// Period display doubling as a two-way stepper. Replaces the old single
// "← Back to P1" link below the fold — both directions are now one tap, in the
// place the scorekeeper is already looking.
function PeriodStepper({
  period,
  running,
  onBack,
  onForward,
  disabled,
}: {
  period: number;
  running: boolean;
  onBack?: () => void;
  onForward?: () => void;
  disabled?: boolean;
}) {
  const arrowCls =
    "w-11 min-h-[44px] flex items-center justify-center rounded-[2px] border border-rule bg-board-3/80 text-ink-dim text-[15px] leading-none transition-colors hover:border-ice hover:text-ice disabled:opacity-40 disabled:hover:border-rule disabled:hover:text-ink-dim";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onBack}
        disabled={disabled || !onBack}
        className={arrowCls}
        aria-label="Go back a period"
      >
        ◀
      </button>
      <span
        className={`chip whitespace-nowrap min-w-[58px] justify-center ${running ? "chip-live" : ""}`}
      >
        {running && <span className="live-dot" />}
        {formatPeriod(period)}
        {/* The clock stays full brightness; this says it is stopped. */}
        {!running && <span className="text-ink-dim">· Paused</span>}
      </span>
      <button
        type="button"
        onClick={onForward}
        disabled={disabled || !onForward}
        className={arrowCls}
        aria-label="Advance a period"
      >
        ▶
      </button>
    </div>
  );
}

const CLOCK_NUDGES = [60, 10, 1] as const;

// Clock editor. Replaces window.prompt, which on iOS Safari steals focus, can't
// be styled, and gave no way to make a small correction without retyping.
function ClockSheet({
  clockSeconds,
  running,
  onCancel,
  onApply,
}: {
  clockSeconds: number;
  running: boolean;
  onCancel: () => void;
  onApply: (next: number) => void;
}) {
  const [value, setValue] = useState(clockSeconds);
  const [text, setText] = useState(formatClock(clockSeconds));
  const [localError, setLocalError] = useState<string | null>(null);

  const nudge = (delta: number) => {
    const next = Math.max(0, Math.min(99 * 60, value + delta));
    setValue(next);
    setText(formatClock(next));
    setLocalError(null);
  };

  const commitText = (raw: string) => {
    const m = raw.trim().match(CLOCK_RE);
    if (!m) {
      setLocalError("Use MM:SS, e.g. 14:30");
      return;
    }
    const next = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    if (next > 99 * 60) {
      setLocalError("Max is 99:00");
      return;
    }
    setValue(next);
    setText(formatClock(next));
    setLocalError(null);
  };

  const nudgeCls =
    "min-h-[48px] font-semibold text-[15px] tracking-[0.08em] rounded-[2px] border border-rule bg-board-3 text-ink-dim hover:border-ice hover:text-ice disabled:opacity-30";

  return (
    <Sheet title="Adjust clock" onCancel={onCancel}>
      <div className="flex flex-col items-center gap-1 py-1">
        <span className="digit text-[52px] leading-none tabular-nums text-ink">
          {formatClock(value)}
        </span>
        <span className="eyebrow text-[12px] text-ink-faint">
          {running ? "clock keeps running" : "clock stays paused"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {CLOCK_NUDGES.map((n) => (
          <button key={`minus-${n}`} type="button" onClick={() => nudge(-n)} disabled={value === 0} className={nudgeCls}>
            −{n === 60 ? "1:00" : `${n}s`}
          </button>
        ))}
        {CLOCK_NUDGES.map((n) => (
          <button key={`plus-${n}`} type="button" onClick={() => nudge(n)} className={nudgeCls}>
            +{n === 60 ? "1:00" : `${n}s`}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-3 rounded-[2px] border border-rule px-3 min-h-[48px]">
        <span className="eyebrow text-[12px] text-ink-faint shrink-0">Set to</span>
        <input
          value={text}
          onChange={(e) => setText(maskClockInput(e.target.value))}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => commitText(e.target.value)}
          inputMode="numeric"
          placeholder="MM:SS"
          aria-label="Set clock to MM:SS"
          className="digit flex-1 bg-transparent text-[18px] tabular-nums text-ink outline-none placeholder:text-ink-faint"
        />
      </label>

      {localError && <p className="text-loss text-[13px]">{localError}</p>}

      <button
        type="button"
        onClick={() => {
          const m = text.trim().match(CLOCK_RE);
          if (text.trim() && !m) {
            setLocalError("Use MM:SS, e.g. 14:30");
            return;
          }
          const finalValue = m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : value;
          if (finalValue > 99 * 60) {
            setLocalError("Max is 99:00");
            return;
          }
          onApply(finalValue);
        }}
        className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border bg-board-3 text-ice border-ice/40 hover:border-ice"
      >
        APPLY
      </button>
    </Sheet>
  );
}

// =============================================================================
// SHEETS
// =============================================================================

function Sheet({
  title,
  subtitle,
  cancelLabel = "Cancel",
  onCancel,
  children,
}: {
  title: string;
  subtitle?: string;
  cancelLabel?: string;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  });
  // Dialog behaviour: focus moves in (unless a field already took it),
  // Tab stays inside, Escape closes, and focus goes back on close.
  useEffect(() => {
    const panel = panelRef.current;
    const prev = document.activeElement as HTMLElement | null;
    if (panel && !panel.contains(document.activeElement)) panel.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancelRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const items = panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input, select, textarea, [href], [tabindex]:not([tabindex="-1"])',
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (prev?.isConnected) prev.focus();
    };
  }, []);
  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-end bg-board/80 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        // The panel only takes focus so Tab starts inside it; the global
        // focus ring would outline the whole sheet.
        style={{ outline: "none", boxShadow: "none" }}
        className="bg-board-2 border-t border-rule-strong rounded-t-lg max-h-[92dvh] flex flex-col"
      >
        <header className="p-3 flex items-center justify-between gap-2 border-b border-rule shrink-0">
          <div className="min-w-0">
            <h3 id={titleId} className="font-semibold text-[18px] tracking-[0.1em]">
              {title}
            </h3>
            {subtitle && (
              <p className="digit text-[13px] text-ink-dim tabular-nums mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-3 shrink-0 font-semibold text-[13px] tracking-[0.08em] uppercase text-ink-dim hover:text-ink"
          >
            {cancelLabel}
          </button>
        </header>
        {/* With voice docked above the sheet (.voice-dock), leave room for it. */}
        <div className="overflow-y-auto overscroll-contain p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] [body:has(.voice-dock)_&]:pb-[calc(104px+env(safe-area-inset-bottom))] space-y-3">
          {children}
        </div>
      </div>
    </div>
  );
}

// A short guide for first-time volunteers, opened from the top bar.
export function ScoreHelp({ voiceEnabled = false }: { voiceEnabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="eyebrow text-[12px] text-ink-faint hover:text-ink min-h-[44px] px-2"
      >
        How to score
      </button>
      {open && (
        <Sheet title="How to score" cancelLabel="Close" onCancel={() => setOpen(false)}>
          <ul className="space-y-3 text-[15px] text-ink-dim leading-snug">
            <li>
              <span className="text-ink font-semibold">Goals and penalties.</span>{" "}Tap GOAL or PENALTY
              on the team&apos;s side, then pick players by jersey number. The time is taken when you tap
              GOAL or PENALTY.
            </li>
            <li>
              <span className="text-ink font-semibold">Clock.</span>{" "}START and PAUSE run it. Tap the time
              to adjust it.
            </li>
            <li>
              <span className="text-ink font-semibold">Periods.</span>{" "}The ◀ ▶ arrows by the period go
              back a period or end this one early. At 0:00, a button to start the next period appears.
            </li>
            <li>
              <span className="text-ink font-semibold">Mistakes.</span>{" "}Tap Undo on the message right after
              saving, or tap any event in the list to edit or delete it.
            </li>
            <li>
              <span className="text-ink font-semibold">In the event list,</span>{" "}A is an assist and PS is
              the penalty shot.
            </li>
            {voiceEnabled && (
              <li>
                <span className="text-ink font-semibold">Voice.</span>{" "}Tap Turn on voice, hold the mic and
                call it like &ldquo;Goal Blue twelve, assists seven and twenty-two.&rdquo;
              </li>
            )}
          </ul>
        </Sheet>
      )}
    </>
  );
}

// "Goal · #7 Alex Boyd" style title for an event, from its row.
function eventTitle(e: EventRow): string {
  return `${e.type === "goal" ? "Goal" : "Penalty"} · ${e.scorer_name ?? "Unknown player"}`;
}

// "Frost Giants · P2 12:57 · Tripping": enough to tell identical names apart.
function eventDetail(e: EventRow, game: Game): string {
  const team = e.team_id === game.homeTeam.id ? game.homeTeam.name : game.awayTeam.name;
  const what =
    e.type === "goal"
      ? [e.assist1_name, e.assist2_name].filter(Boolean).length
        ? `A: ${[e.assist1_name, e.assist2_name].filter(Boolean).join(", ")}`
        : "Unassisted"
      : e.penalty_type === "other"
        ? e.penalty_type_other || "Other"
        : prettyPenalty(e.penalty_type);
  return `${team} · ${formatPeriod(e.period)} ${formatClock(e.clock_seconds)} · ${what}`;
}

function DeleteEventSheet({
  event,
  game,
  onCancel,
  onConfirm,
}: {
  event: EventRow;
  game: Game;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // The team whose score drops: the scorer's for a goal, the shooter's
  // (opposite the offender) for a penalty shot that went in.
  const scoredFor =
    event.type === "goal"
      ? event.team_id
      : event.penalty_shot_result === "goal"
        ? event.team_id === game.homeTeam.id
          ? game.awayTeam.id
          : game.homeTeam.id
        : null;
  const away = game.awayScore - (scoredFor === game.awayTeam.id ? 1 : 0);
  const home = game.homeScore - (scoredFor === game.homeTeam.id ? 1 : 0);
  const noun = event.type === "goal" ? "goal" : "penalty";
  return (
    <Sheet title={`Delete this ${noun}?`} subtitle={`${event.scorer_name ?? "Unknown player"} · ${eventDetail(event, game)}`} onCancel={onCancel}>
      <p className="text-[15px] text-ink-dim">
        {scoredFor ? `The score goes back to ${away}–${home}.` : "The score doesn't change."}
      </p>
      <button
        type="button"
        onClick={onConfirm}
        className="w-full min-h-[48px] font-semibold text-[15px] rounded-[2px] border border-loss/60 text-loss hover:border-loss"
      >
        Delete {noun}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="w-full min-h-[52px] font-semibold text-[16px] rounded-[2px] border bg-board-3 text-ink border-rule-strong hover:border-ice"
      >
        Keep it
      </button>
    </Sheet>
  );
}

function GoalSheet({
  game,
  initialTeamId,
  homeRoster,
  awayRoster,
  onCancel,
  onSubmit,
}: {
  game: Game;
  initialTeamId: string;
  homeRoster: RosterPlayer[];
  awayRoster: RosterPlayer[];
  onCancel: () => void;
  onSubmit: (p: {
    teamId: string;
    scorerId: string;
    assist1Id?: string | null;
    assist2Id?: string | null;
    period: number;
    clockSeconds: number;
  }) => void;
}) {
  const teamId = initialTeamId;
  const [scorerId, setScorerId] = useState<string | null>(null);
  const [a1, setA1] = useState<string | null>(null);
  const [a2, setA2] = useState<string | null>(null);

  const teamRoster = teamId === game.homeTeam.id ? homeRoster : awayRoster;
  const teamLabel = teamId === game.homeTeam.id ? game.homeTeam.name : game.awayTeam.name;

  const step: "scorer" | "assists" = !scorerId ? "scorer" : "assists";

  return (
    <Sheet
      title={`Goal · ${teamLabel}`}
      subtitle={`${formatPeriod(game.period)} · ${formatClock(game.clockSeconds)}`}
      onCancel={onCancel}
    >
      {step === "scorer" && (
        <div className="space-y-2">
          <p className="eyebrow text-[12px]">Scorer</p>
          <PlayerGrid roster={teamRoster} onPick={(id) => setScorerId(id)} />
        </div>
      )}

      {step === "assists" && scorerId && (
        <div className="space-y-3">
          <Summary
            label="Scorer"
            name={playerLabel(teamRoster, scorerId)}
            onChange={() => {
              setScorerId(null);
              setA1(null);
              setA2(null);
            }}
          />
          {a1 && (
            <Summary
              label="Assist 1"
              name={playerLabel(teamRoster, a1)}
              onClear={() => {
                setA1(null);
                setA2(null);
              }}
            />
          )}
          {a2 && (
            <Summary
              label="Assist 2"
              name={playerLabel(teamRoster, a2)}
              onClear={() => setA2(null)}
            />
          )}

          {/* Show one assist picker at a time so the confirm button stays
              in view. After A1 is chosen the same area swaps to A2. */}
          {!a2 && (
            <>
              <p className="eyebrow text-[12px]">
                {a1 ? "Assist 2 (optional)" : "Assist 1 (optional)"}
              </p>
              <PlayerGrid
                roster={teamRoster.filter(
                  (p) => p.id !== scorerId && p.id !== a1,
                )}
                onPick={(id) => (a1 ? setA2(id) : setA1(id))}
              />
            </>
          )}

          <button
            type="button"
            onClick={() =>
              onSubmit({
                teamId,
                scorerId,
                assist1Id: a1,
                assist2Id: a2,
                period: game.period,
                clockSeconds: game.clockSeconds,
              })
            }
            className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] bg-goal text-board border border-goal hover:bg-goal-glow"
          >
            CONFIRM GOAL{a1 ? "" : " · NO ASSISTS"}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function PenaltySheet({
  game,
  initialTeamId,
  homeRoster,
  awayRoster,
  onCancel,
  onSubmit,
}: {
  game: Game;
  initialTeamId: string;
  homeRoster: RosterPlayer[];
  awayRoster: RosterPlayer[];
  onCancel: () => void;
  onSubmit: (p: {
    committingTeamId: string;
    offenderId: string;
    penaltyType: PenaltyType;
    penaltyTypeOther?: string | null;
    shotTakerId: string;
    shotResult: "goal" | "saved";
    period: number;
    clockSeconds: number;
  }) => void;
}) {
  const teamId = initialTeamId;
  const [offenderId, setOffenderId] = useState<string | null>(null);
  const [penaltyType, setPenaltyType] = useState<PenaltyType | null>(null);
  const [otherText, setOtherText] = useState("");
  const [shotTakerId, setShotTakerId] = useState<string | null>(null);
  const [shotResult, setShotResult] = useState<"goal" | "saved" | null>(null);

  const committingRoster = teamId === game.homeTeam.id ? homeRoster : awayRoster;
  const opposingRoster = teamId === game.homeTeam.id ? awayRoster : homeRoster;
  const teamLabel = teamId === game.homeTeam.id ? game.homeTeam.name : game.awayTeam.name;
  const opposingLabel = teamId === game.homeTeam.id ? game.awayTeam.name : game.homeTeam.name;

  const step: "offender" | "type" | "shot" =
    !offenderId ? "offender" : !penaltyType ? "type" : "shot";

  const canSubmit =
    !!offenderId &&
    !!penaltyType &&
    (penaltyType !== "other" || otherText.trim().length > 0) &&
    !!shotTakerId &&
    !!shotResult;

  return (
    <Sheet
      title={`Penalty · ${teamLabel}`}
      subtitle={`${formatPeriod(game.period)} · ${formatClock(game.clockSeconds)}`}
      onCancel={onCancel}
    >
      {step === "offender" && (
        <div className="space-y-2">
          <p className="eyebrow text-[12px]">Offender</p>
          <PlayerGrid roster={committingRoster} onPick={setOffenderId} />
        </div>
      )}

      {step === "type" && offenderId && (
        <div className="space-y-2">
          <Summary
            label="Offender"
            name={playerLabel(committingRoster, offenderId)}
            onChange={() => setOffenderId(null)}
          />
          <p className="eyebrow text-[12px]">Penalty</p>
          <div className="grid grid-cols-2 gap-2">
            {PENALTY_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setPenaltyType(t)}
                className="min-h-[52px] px-2 font-semibold text-[16px] text-ink border border-rule rounded-[2px] hover:border-rule-strong"
              >
                {prettyPenalty(t)}
              </button>
            ))}
          </div>
        </div>
      )}

      {step === "shot" && offenderId && penaltyType && (
        <div className="space-y-3">
          <Summary
            label={`${prettyPenalty(penaltyType)} on`}
            name={playerLabel(committingRoster, offenderId)}
            onChange={() => {
              setPenaltyType(null);
              setOtherText("");
              setShotTakerId(null);
              setShotResult(null);
            }}
          />
          {penaltyType === "other" && (
            <input
              type="text"
              autoFocus
              placeholder="Describe penalty"
              value={otherText}
              onChange={(e) => setOtherText(e.target.value)}
              className="w-full min-h-[40px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[14px] text-ink placeholder:text-ink-faint"
            />
          )}
          <p className="eyebrow text-[12px]">{opposingLabel} takes the shot</p>
          <PlayerGrid
            roster={opposingRoster}
            selectedId={shotTakerId}
            onPick={(id) => setShotTakerId(id)}
          />
          <p className="eyebrow text-[12px]">Result</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShotResult("goal")}
              aria-pressed={shotResult === "goal"}
              className={`min-h-[52px] font-semibold text-[16px] tracking-[0.06em] rounded-[2px] border ${
                shotResult === "goal"
                  ? "bg-goal text-board border-goal"
                  : "border-rule text-ink-dim"
              }`}
            >
              GOAL
            </button>
            <button
              type="button"
              onClick={() => setShotResult("saved")}
              aria-pressed={shotResult === "saved"}
              className={`min-h-[52px] font-semibold text-[16px] tracking-[0.06em] rounded-[2px] border ${
                shotResult === "saved"
                  ? "bg-ice text-board border-ice"
                  : "border-rule text-ink-dim"
              }`}
            >
              SAVED
            </button>
          </div>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                committingTeamId: teamId,
                offenderId,
                penaltyType,
                penaltyTypeOther: penaltyType === "other" ? otherText : null,
                shotTakerId: shotTakerId!,
                shotResult: shotResult!,
                period: game.period,
                clockSeconds: game.clockSeconds,
              })
            }
            className={`w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border ${
              canSubmit
                ? "bg-ice text-board border-ice"
                : "bg-board-3 text-ink-faint border-rule cursor-not-allowed"
            }`}
          >
            CONFIRM PENALTY
          </button>
          {!canSubmit && (
            <p className="text-[13px] text-ink-dim text-center">
              {penaltyType === "other" && !otherText.trim()
                ? "Describe the penalty"
                : !shotTakerId && !shotResult
                  ? "Pick the shooter and the result"
                  : !shotTakerId
                    ? "Pick the shooter"
                    : "Pick goal or saved"}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

function AdvanceSheet({
  game,
  onCancel,
  onConfirm,
}: {
  game: Game;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const tied = game.homeScore === game.awayScore;
  const next = game.period + 1;
  const isP3 = game.period === 3;
  const isOT = game.period === 4;
  let heading: string;
  let body: string;
  if (isOT) {
    heading = "OT tied → Shootout";
    body = "OT ended tied. Move to a shootout — track tallies with the per-team +/− buttons.";
  } else if (isP3) {
    heading = "End regulation → Overtime";
    body = "Score is tied. Advance to a 5-minute sudden-death OT period.";
  } else {
    heading = `End ${formatPeriod(game.period)} → ${formatPeriod(next)}`;
    body = `The clock will reset for ${formatPeriod(next)}.`;
  }
  // tied is unused in the non-P3 branches but kept to clarify the contract.
  void tied;
  return (
    <Sheet title={heading} onCancel={onCancel}>
      <p className="text-[14px] text-ink-dim">{body}</p>
      <button
        type="button"
        onClick={onConfirm}
        className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] bg-board-3 text-ink border border-rule-strong hover:border-ice"
      >
        Confirm
      </button>
    </Sheet>
  );
}

function FinalizeSheet({
  game,
  onCancel,
  onConfirm,
}: {
  game: Game;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // Mirror server logic for the preview — we don't re-finalize here, just
  // describe what's about to happen so the scorekeeper can sanity-check.
  let decided: "regulation" | "ot" | "shootout";
  let homeScore = game.homeScore;
  let awayScore = game.awayScore;
  if (game.period === 5) {
    decided = "shootout";
    if (game.shootoutHomeGoals > game.shootoutAwayGoals) homeScore += 1;
    else if (game.shootoutAwayGoals > game.shootoutHomeGoals) awayScore += 1;
  } else if (game.period === 4) {
    decided = "ot";
  } else {
    decided = "regulation";
  }
  const winner =
    homeScore > awayScore
      ? game.homeTeam
      : awayScore > homeScore
        ? game.awayTeam
        : null;
  const decidedLabel =
    decided === "regulation" ? "FINAL" : decided === "ot" ? "FINAL/OT" : "FINAL/SO";
  return (
    <Sheet title="Finalize game" onCancel={onCancel}>
      <p className="text-[13px] text-ink-dim">
        Locks the score and posts it to standings and stats. It leaves the scorekeeping list.
      </p>
      <div className="panel-bare p-3">
        <div className="grid grid-cols-3 items-center gap-2">
          <div className="flex flex-col items-start min-w-0">
            <span
              className="font-semibold text-[12px] tracking-[0.1em] uppercase truncate"
              style={{ color: game.awayTeam.color }}
            >
              {game.awayTeam.name}
            </span>
            <span className="digit text-[32px] leading-none mt-1">{awayScore}</span>
            {decided === "shootout" && (
              <span className="eyebrow text-[12px] text-ink-faint mt-1">
                SO {game.shootoutAwayGoals}
              </span>
            )}
          </div>
          <div className="flex flex-col items-center">
            <span className="eyebrow text-[12px] text-ink-faint">{decidedLabel}</span>
          </div>
          <div className="flex flex-col items-end min-w-0">
            <span
              className="font-semibold text-[12px] tracking-[0.1em] uppercase truncate"
              style={{ color: game.homeTeam.color }}
            >
              {game.homeTeam.name}
            </span>
            <span className="digit text-[32px] leading-none mt-1">{homeScore}</span>
            {decided === "shootout" && (
              <span className="eyebrow text-[12px] text-ink-faint mt-1">
                SO {game.shootoutHomeGoals}
              </span>
            )}
          </div>
        </div>
        {winner && (
          <p className="text-center text-[12px] mt-2" style={{ color: winner.color }}>
            {winner.name} win
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onConfirm}
        className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] bg-ice text-board border border-ice hover:opacity-90"
      >
        CONFIRM FINALIZE
      </button>
    </Sheet>
  );
}

function FieldRow({
  label,
  value,
  onTap,
}: {
  label: string;
  value: string;
  onTap: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onTap}
      className="w-full min-h-[48px] px-3 py-2 flex items-center gap-3 text-left rounded-[2px] border border-rule hover:border-rule-strong hover:text-ink"
    >
      <span className="eyebrow text-[12px] text-ink-faint w-20 shrink-0">{label}</span>
      <span className="text-[14px] text-ink flex-1 truncate">{value}</span>
      <span className="eyebrow text-[12px] text-ink-faint shrink-0" aria-hidden>▸</span>
    </button>
  );
}

function EditEventSheet({
  game,
  event,
  homeRoster,
  awayRoster,
  onCancel,
  onSubmit,
}: {
  game: Game;
  event: EventRow;
  homeRoster: RosterPlayer[];
  awayRoster: RosterPlayer[];
  onCancel: () => void;
  onSubmit: (payload: EditPayload) => void;
}) {
  const isGoal = event.type === "goal";
  const eventTeamRoster = event.team_id === game.homeTeam.id ? homeRoster : awayRoster;
  const opposingRoster = event.team_id === game.homeTeam.id ? awayRoster : homeRoster;
  const teamLabel = event.team_id === game.homeTeam.id ? game.homeTeam.name : game.awayTeam.name;

  // Shared field state, seeded from the event.
  const [scorerId, setScorerId] = useState<string | null>(event.scorer_id);
  const [a1, setA1] = useState<string | null>(event.assist1_id);
  const [a2, setA2] = useState<string | null>(event.assist2_id);
  const [penaltyType, setPenaltyType] = useState<PenaltyType | null>(
    (event.penalty_type as PenaltyType | null) ?? null,
  );
  const [otherText, setOtherText] = useState(event.penalty_type_other ?? "");
  const [shotTakerId, setShotTakerId] = useState<string | null>(event.shooter_id);
  const [shotResult, setShotResult] = useState<"goal" | "saved" | null>(
    event.penalty_shot_result,
  );
  const [period, setPeriod] = useState<number>(event.period);
  const [clock, setClock] = useState<number>(event.clock_seconds);

  // Which field's picker is open; null = the field list.
  const [field, setField] = useState<
    null | "scorer" | "a1" | "a2" | "offender" | "type" | "shotTaker" | "period" | "time"
  >(null);
  const [clockText, setClockText] = useState(formatClock(event.clock_seconds));
  const [localError, setLocalError] = useState<string | null>(null);

  const nameOf = (roster: RosterPlayer[], id: string | null) =>
    (id && roster.find((p) => p.id === id)?.name) || "—";

  const canSave = isGoal
    ? !!scorerId
    : !!scorerId &&
      !!penaltyType &&
      (penaltyType !== "other" || otherText.trim().length > 0) &&
      !!shotTakerId &&
      !!shotResult;
  // Note: for a penalty the offender is stored/edited via `scorerId`.
  const dirty =
    scorerId !== event.scorer_id ||
    a1 !== event.assist1_id ||
    a2 !== event.assist2_id ||
    penaltyType !== ((event.penalty_type as PenaltyType | null) ?? null) ||
    otherText !== (event.penalty_type_other ?? "") ||
    shotTakerId !== event.shooter_id ||
    shotResult !== event.penalty_shot_result ||
    period !== event.period ||
    clock !== event.clock_seconds;

  const commit = () => {
    if (isGoal) {
      onSubmit({
        type: "goal",
        scorerId: scorerId!,
        assist1Id: a1,
        assist2Id: a2,
        period,
        clockSeconds: clock,
      });
    } else {
      onSubmit({
        type: "penalty",
        offenderId: scorerId!,
        penaltyType: penaltyType!,
        penaltyTypeOther: penaltyType === "other" ? otherText.trim() : null,
        shotTakerId: shotTakerId!,
        shotResult: shotResult!,
        period,
        clockSeconds: clock,
      });
    }
  };

  const title = `Edit ${isGoal ? "Goal" : "Penalty"} · ${teamLabel}`;

  // Picker sub-views ---------------------------------------------------------
  if (field === "scorer" || field === "offender") {
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">{isGoal ? "Scorer" : "Offender"}</p>
        <PlayerGrid
          roster={eventTeamRoster}
          selectedId={scorerId}
          onPick={(id) => {
            setScorerId(id);
            setField(null);
          }}
        />
      </Sheet>
    );
  }
  if (field === "a1" || field === "a2") {
    const isA1 = field === "a1";
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">{isA1 ? "Assist 1" : "Assist 2"}</p>
        <PlayerGrid
          roster={eventTeamRoster.filter(
            (p) => p.id !== scorerId && p.id !== (isA1 ? a2 : a1),
          )}
          selectedId={isA1 ? a1 : a2}
          allowDeselect
          onPick={(id) => {
            const cur = isA1 ? a1 : a2;
            const next = cur === id ? null : id;
            if (isA1) setA1(next);
            else setA2(next);
            setField(null);
          }}
        />
      </Sheet>
    );
  }
  if (field === "shotTaker") {
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">Shot taker</p>
        <PlayerGrid
          roster={opposingRoster}
          selectedId={shotTakerId}
          onPick={(id) => {
            setShotTakerId(id);
            setField(null);
          }}
        />
      </Sheet>
    );
  }
  if (field === "type") {
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">Penalty</p>
        <div className="grid grid-cols-2 gap-2">
          {PENALTY_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setPenaltyType(t);
                setField(null);
              }}
              aria-pressed={penaltyType === t}
              className={`min-h-[52px] px-2 font-semibold text-[16px] border rounded-[2px] ${
                penaltyType === t
                  ? "bg-board-3 border-ice text-ink"
                  : "border-rule text-ink hover:border-rule-strong"
              }`}
            >
              {prettyPenalty(t)}
            </button>
          ))}
        </div>
      </Sheet>
    );
  }
  if (field === "period") {
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">Period</p>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: game.period }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPeriod(p);
                setField(null);
              }}
              aria-pressed={period === p}
              className={`min-h-[48px] font-semibold text-[13px] tracking-[0.06em] border rounded-[2px] ${
                period === p
                  ? "bg-board-3 border-ice text-ink"
                  : "border-rule text-ink-dim hover:border-rule-strong hover:text-ink"
              }`}
            >
              {formatPeriod(p)}
            </button>
          ))}
        </div>
      </Sheet>
    );
  }
  if (field === "time") {
    return (
      <Sheet title={title} onCancel={onCancel}>
        <StepBack onBack={() => setField(null)} label="Back" />
        <p className="eyebrow text-[12px]">Time (MM:SS)</p>
        <input
          type="text"
          autoFocus
          inputMode="numeric"
          value={clockText}
          onChange={(e) => setClockText(maskClockInput(e.target.value))}
          className="w-full min-h-[44px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[16px] text-ink tabular-nums"
        />
        {localError && <p className="text-loss text-[12px]">{localError}</p>}
        <button
          type="button"
          onClick={() => {
            const m = clockText.match(CLOCK_RE);
            if (!m) {
              setLocalError("Use MM:SS format, e.g. 14:30");
              return;
            }
            const secs = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
            if (secs > 99 * 60) {
              setLocalError("Clock must be between 0:00 and 99:00");
              return;
            }
            setLocalError(null);
            setClock(secs);
            setField(null);
          }}
          className="w-full min-h-[48px] font-semibold text-[14px] tracking-[0.06em] rounded-[2px] bg-board-3 text-ink border border-rule-strong hover:border-ice"
        >
          Set time
        </button>
      </Sheet>
    );
  }

  // Field list ---------------------------------------------------------------
  return (
    <Sheet title={title} onCancel={onCancel}>
      <div className="space-y-1.5">
        {isGoal ? (
          <>
            <FieldRow label="Scorer" value={nameOf(eventTeamRoster, scorerId)} onTap={() => setField("scorer")} />
            <FieldRow label="Assist 1" value={nameOf(eventTeamRoster, a1)} onTap={() => setField("a1")} />
            <FieldRow label="Assist 2" value={nameOf(eventTeamRoster, a2)} onTap={() => setField("a2")} />
          </>
        ) : (
          <>
            <FieldRow label="Offender" value={nameOf(eventTeamRoster, scorerId)} onTap={() => setField("offender")} />
            <FieldRow
              label="Penalty"
              value={penaltyType ? (penaltyType === "other" ? otherText || "Other" : prettyPenalty(penaltyType)) : "—"}
              onTap={() => setField("type")}
            />
            {penaltyType === "other" && (
              <input
                type="text"
                placeholder="Describe penalty"
                value={otherText}
                onChange={(e) => setOtherText(e.target.value)}
                className="w-full min-h-[44px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[14px] text-ink placeholder:text-ink-faint"
              />
            )}
            <FieldRow label="Shot taker" value={nameOf(opposingRoster, shotTakerId)} onTap={() => setField("shotTaker")} />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShotResult("goal")}
                aria-pressed={shotResult === "goal"}
                className={`min-h-[48px] font-semibold text-[14px] tracking-[0.06em] rounded-[2px] border ${
                  shotResult === "goal" ? "bg-goal text-board border-goal" : "border-rule text-ink-dim"
                }`}
              >
                GOAL
              </button>
              <button
                type="button"
                onClick={() => setShotResult("saved")}
                aria-pressed={shotResult === "saved"}
                className={`min-h-[48px] font-semibold text-[14px] tracking-[0.06em] rounded-[2px] border ${
                  shotResult === "saved" ? "bg-ice text-board border-ice" : "border-rule text-ink-dim"
                }`}
              >
                SAVED
              </button>
            </div>
          </>
        )}
        <FieldRow label="Period" value={formatPeriod(period)} onTap={() => setField("period")} />
        <FieldRow label="Time" value={formatClock(clock)} onTap={() => { setClockText(formatClock(clock)); setLocalError(null); setField("time"); }} />
      </div>
      <button
        type="button"
        disabled={!canSave || !dirty}
        onClick={commit}
        className={`w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border ${
          canSave && dirty ? "bg-ice text-board border-ice" : "bg-board-3 text-ink-faint border-rule cursor-not-allowed"
        }`}
      >
        {dirty ? "SAVE CHANGES" : "NO CHANGES"}
      </button>
    </Sheet>
  );
}

function PlayerGrid({
  roster,
  selectedId,
  onPick,
  allowDeselect,
  disabled,
}: {
  roster: RosterPlayer[];
  selectedId?: string | null;
  onPick: (id: string) => void;
  allowDeselect?: boolean;
  disabled?: boolean;
}) {
  const sorted = useMemo(() => {
    const order: Record<Position, number> = { forward: 0, defense: 1, goalie: 2 };
    return [...roster].sort((a, b) => {
      const oa = order[a.position] ?? 9;
      const ob = order[b.position] ?? 9;
      if (oa !== ob) return oa - ob;
      // Scorekeepers read the number on the sweater: numbers first, in order.
      const na = a.number ?? Number.POSITIVE_INFINITY;
      const nb = b.number ?? Number.POSITIVE_INFINITY;
      if (na !== nb) return na - nb;
      return a.name.localeCompare(b.name);
    });
  }, [roster]);

  if (disabled) {
    return (
      <p className="eyebrow text-[12px] text-ink-faint italic">
        Pick A1 first to enable A2.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-1.5">
      {sorted.map((p) => {
        const isSelected = selectedId === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p.id)}
            aria-pressed={isSelected}
            className={`min-h-[48px] px-3 py-2 text-left rounded-[2px] border flex items-center gap-2 ${
              isSelected
                ? "bg-ice/15 border-ice text-ink"
                : "border-rule text-ink-dim hover:border-rule-strong hover:text-ink"
            }`}
          >
            <span className="digit text-[20px] leading-none w-7 shrink-0 text-ink tabular-nums">
              {p.number ?? "–"}
            </span>
            <span className="text-[14px] leading-tight flex-1 min-w-0 line-clamp-2">{p.name}</span>
            <span
              className={`eyebrow text-[12px] ${
                p.position === "goalie" ? "text-ice" : "text-ink-faint"
              }`}
            >
              {p.position === "forward" ? "FWD" : p.position === "defense" ? "DEF" : "G"}
            </span>
            {p.isSub && <span className="eyebrow text-[12px] text-ink">SUB</span>}
            {isSelected && (
              <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-ice" fill="none">
                <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        );
      })}
      {allowDeselect && selectedId && (
        <button
          type="button"
          onClick={() => onPick(selectedId)}
          className="col-span-2 min-h-[40px] eyebrow text-[12px] text-ink-faint hover:text-ink"
        >
          Clear selection
        </button>
      )}
    </div>
  );
}

function StepBack({ onBack, label }: { onBack: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="eyebrow text-[12px] text-ink-dim hover:text-ink min-h-[36px]"
    >
      ← {label}
    </button>
  );
}

function Summary({
  label,
  name,
  onClear,
  onChange,
}: {
  label: string;
  name: string;
  onClear?: () => void;
  onChange?: () => void;
}) {
  if (onChange) {
    // The whole row steps back to change this pick.
    return (
      <button
        type="button"
        onClick={onChange}
        className="panel-bare w-full min-h-[48px] p-2 px-3 text-[15px] flex items-center gap-2 text-left hover:border-rule-strong"
      >
        <span className="eyebrow text-[12px] shrink-0">{label}</span>
        <span className="text-ink flex-1 truncate">{name}</span>
        <span className="font-semibold text-[12px] tracking-[0.08em] uppercase text-ice shrink-0">
          Change
        </span>
      </button>
    );
  }
  return (
    <div className="panel-bare p-2 px-3 text-[13px] flex items-center gap-2">
      <span className="eyebrow text-[12px] shrink-0">{label}</span>
      <span className="text-ink flex-1 truncate">{name}</span>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={`Clear ${label}`}
          className="eyebrow text-[12px] text-ink-faint hover:text-ink min-h-[28px] px-1 shrink-0"
        >
          ✕
        </button>
      )}
    </div>
  );
}

// "#7 Alex Boyd": scorekeepers match players by the number on the sweater.
function playerLabel(roster: RosterPlayer[], id: string | null): string {
  const p = roster.find((r) => r.id === id);
  if (!p) return "?";
  return p.number != null ? `#${p.number} ${p.name}` : p.name;
}
