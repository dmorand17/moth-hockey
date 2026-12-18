"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createNewSub, startGame, updateRoster } from "@/app/score/[gameId]/actions";
import type { CheckInPlayer as VoiceCheckInPlayer, CheckInState } from "@/lib/milkman/checkin";
import { registerCheckIn } from "@/lib/milkman/checkin-registry";
import { describeChange, type CheckInChange } from "@/lib/milkman/checkin-change";

export type Position = "forward" | "defense" | "goalie";

type Availability = "in" | "out" | null;

type RosterPlayer = {
  id: string;
  name: string;
  position: Position;
  availability?: Availability;
  number?: number | null;
};

type Team = { id: string; name: string; color: string };

type Props = {
  gameId: string;
  homeTeam: Team;
  awayTeam: Team;
  homeRoster: RosterPlayer[];
  awayRoster: RosterPlayer[];
  addableSubs: { id: string; name: string }[];
  // "start" → first-time check-in; submit flips game to live.
  // "update" → editing a live or final game's lineup.
  mode?: "start" | "update";
  // Players already pre-checked. In update mode, callers seed this with
  // the union of existing game_appearances. Defaults to "all roster players".
  initiallyChecked?: string[];
  // Player IDs that can't be removed (have game events). Update mode only.
  lockedPlayerIds?: string[];
  // After-success redirect (e.g. back to /score/[gameId]). Defaults to refresh.
  redirectTo?: string;
  // Subs a captain/admin lined up before the game (game_subs). They start
  // added and checked; the scorekeeper can still uncheck them.
  initialSubs?: { side: "home" | "away"; id: string; name: string; position: Position }[];
};

type CheckInPlayer = RosterPlayer & { isSub: boolean };

export function RosterCheckIn({
  gameId,
  homeTeam,
  awayTeam,
  homeRoster,
  awayRoster,
  addableSubs,
  mode = "start",
  initiallyChecked,
  lockedPlayerIds,
  redirectTo,
  initialSubs = [],
}: Props) {
  const locked = useMemo(() => new Set(lockedPlayerIds ?? []), [lockedPlayerIds]);
  const subsFor = (side: "home" | "away"): CheckInPlayer[] =>
    initialSubs
      .filter((s) => s.side === side)
      .map((s) => ({ id: s.id, name: s.name, position: s.position, isSub: true }));
  const [home, setHome] = useState<CheckInPlayer[]>(
    () => [...homeRoster.map((p) => ({ ...p, isSub: false })), ...subsFor("home")],
  );
  const [away, setAway] = useState<CheckInPlayer[]>(
    () => [...awayRoster.map((p) => ({ ...p, isSub: false })), ...subsFor("away")],
  );
  const [checked, setChecked] = useState<Set<string>>(
    () =>
      new Set([
        ...(initiallyChecked ?? [...homeRoster.map((p) => p.id), ...awayRoster.map((p) => p.id)]),
        ...initialSubs.map((s) => s.id),
      ]),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Starting makes the game live, with no undo in the app, so it asks first.
  const [confirming, setConfirming] = useState(false);
  const router = useRouter();

  const homeGoalies = useMemo(
    () => home.filter((p) => checked.has(p.id) && p.position === "goalie").length,
    [home, checked],
  );
  const awayGoalies = useMemo(
    () => away.filter((p) => checked.has(p.id) && p.position === "goalie").length,
    [away, checked],
  );
  const homeChecked = useMemo(() => home.filter((p) => checked.has(p.id)).length, [home, checked]);
  const awayChecked = useMemo(() => away.filter((p) => checked.has(p.id)).length, [away, checked]);

  // The Milkman's last change: its rows flash, and a strip at the top offers an undo.
  type Snapshot = { home: CheckInPlayer[]; away: CheckInPlayer[]; checked: Set<string> };
  const [voiceChange, setVoiceChange] = useState<(CheckInChange & { before: Snapshot; at: number }) | null>(null);
  const [flash, setFlash] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!voiceChange) return;
    const unflash = setTimeout(() => setFlash(new Set()), 1600);
    const hide = setTimeout(() => setVoiceChange(null), 8000);
    return () => {
      clearTimeout(unflash);
      clearTimeout(hide);
    };
  }, [voiceChange]);

  // Before the game, the Milkman can tick and untick this list by voice
  // (lib/milkman/checkin-registry). It changes the same unsaved state as a tap;
  // START GAME is still the only save.
  const latest = useRef({ home, away, checked, addableSubs });
  useEffect(() => {
    latest.current = { home, away, checked, addableSubs };
  });
  useEffect(() => {
    if (mode !== "start") return;
    const signature = () => {
      const { home: h, away: a, checked: c } = latest.current;
      const subs = [...h, ...a].filter((p) => p.isSub).map((p) => p.id);
      return JSON.stringify([[...c].sort(), subs.sort()]);
    };
    const opened = signature();
    const toVoice = (ps: CheckInPlayer[]): VoiceCheckInPlayer[] =>
      ps.map((p) => ({ id: p.id, name: p.name, number: p.number ?? null, position: p.position, isSub: p.isSub }));
    // Keep the screen's own rows (availability marks); append anything new.
    const merge = (cur: CheckInPlayer[], next: VoiceCheckInPlayer[]): CheckInPlayer[] =>
      next.map((p) => cur.find((c) => c.id === p.id) ?? { ...p });
    return registerCheckIn({
      read: (): CheckInState => {
        const l = latest.current;
        const listed = new Set([...l.home, ...l.away].map((p) => p.id));
        return {
          home: { team: { id: homeTeam.id, name: homeTeam.name }, players: toVoice(l.home) },
          away: { team: { id: awayTeam.id, name: awayTeam.name }, players: toVoice(l.away) },
          checked: l.checked,
          addable: l.addableSubs.filter((p) => !listed.has(p.id)),
        };
      },
      apply: (next) => {
        const l = latest.current;
        const nextHome = merge(l.home, next.home.players);
        const nextAway = merge(l.away, next.away.players);
        const nextChecked = new Set(next.checked);
        // Update the ref now too: the next voice command may arrive before a re-render.
        latest.current = { ...l, home: nextHome, away: nextAway, checked: nextChecked };
        setHome(nextHome);
        setAway(nextAway);
        setChecked(nextChecked);
        const listed = new Set([...l.home, ...l.away].map((p) => p.id));
        const added = new Set([...nextHome, ...nextAway].filter((p) => !listed.has(p.id)).map((p) => p.id));
        const change = describeChange(l.checked, nextChecked, [...nextHome, ...nextAway], added);
        if (change) {
          setVoiceChange({ ...change, before: { home: l.home, away: l.away, checked: l.checked }, at: Date.now() });
          setFlash(new Set(change.ids));
        }
      },
      dirty: () => signature() !== opened,
    });
  }, [mode, homeTeam.id, homeTeam.name, awayTeam.id, awayTeam.name]);

  const undoVoiceChange = () => {
    if (!voiceChange) return;
    const { before } = voiceChange;
    latest.current = { ...latest.current, ...before };
    setHome(before.home);
    setAway(before.away);
    setChecked(before.checked);
    setVoiceChange(null);
    setFlash(new Set());
  };

  const canStart =
    homeGoalies >= 1 && awayGoalies >= 1 && homeChecked > 0 && awayChecked > 0 && !pending;

  const toggle = (id: string) => {
    if (locked.has(id) && checked.has(id)) return; // can't uncheck a locked player
    setChecked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const usedSubIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of home) if (p.isSub) ids.add(p.id);
    for (const p of away) if (p.isSub) ids.add(p.id);
    return ids;
  }, [home, away]);

  const onAddExistingSub = (
    teamSide: "home" | "away",
    playerId: string,
    name: string,
    position: Position,
  ) => {
    const setter = teamSide === "home" ? setHome : setAway;
    setter((cur) => {
      // If player already added (e.g. user adjusts position), update position.
      const idx = cur.findIndex((p) => p.id === playerId);
      if (idx >= 0) {
        const next = [...cur];
        next[idx] = { ...next[idx], position };
        return next;
      }
      return [...cur, { id: playerId, name, position, isSub: true }];
    });
    setChecked((cur) => new Set(cur).add(playerId));
  };

  const onCreateAndAddSub = async (
    teamSide: "home" | "away",
    firstName: string,
    lastName: string,
    position: Position,
  ) => {
    setError(null);
    const res = await createNewSub({ firstName, lastName, position });
    if (!res.ok) {
      setError(res.error);
      toast.error(res.error);
      return false;
    }
    const setter = teamSide === "home" ? setHome : setAway;
    setter((cur) => [
      ...cur,
      {
        id: res.player.id,
        name: `${res.player.first_name} ${res.player.last_name}`,
        position: res.player.position,
        isSub: true,
      },
    ]);
    setChecked((cur) => new Set(cur).add(res.player.id));
    return true;
  };

  const onSubmit = () => {
    setError(null);
    const homeRosterPayload = home
      .filter((p) => checked.has(p.id))
      .map((p) => ({ playerId: p.id, position: p.position, isSub: p.isSub }));
    const awayRosterPayload = away
      .filter((p) => checked.has(p.id))
      .map((p) => ({ playerId: p.id, position: p.position, isSub: p.isSub }));

    startTransition(async () => {
      const action = mode === "update" ? updateRoster : startGame;
      const res = await action({
        gameId,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        homeRoster: homeRosterPayload,
        awayRoster: awayRosterPayload,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(res.message ?? "Saved");
      if (redirectTo) {
        router.push(redirectTo);
      } else {
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* The marks were only explained in a hover tooltip, which touch
          screens never show. */}
      <p className="text-[13px] text-ink-dim">
        IN and OUT are each player&apos;s own reply for this game. — means no reply yet.
      </p>
      <TeamRoster
        team={awayTeam}
        side="away"
        players={away}
        checked={checked}
        locked={locked}
        flash={flash}
        onToggle={toggle}
        addableSubs={addableSubs.filter((p) => !usedSubIds.has(p.id))}
        onAddExistingSub={(id, name, pos) => onAddExistingSub("away", id, name, pos)}
        onCreateNewSub={(f, l, pos) => onCreateAndAddSub("away", f, l, pos)}
        goalieCount={awayGoalies}
      />
      <TeamRoster
        team={homeTeam}
        side="home"
        players={home}
        checked={checked}
        locked={locked}
        flash={flash}
        onToggle={toggle}
        addableSubs={addableSubs.filter((p) => !usedSubIds.has(p.id))}
        onAddExistingSub={(id, name, pos) => onAddExistingSub("home", id, name, pos)}
        onCreateNewSub={(f, l, pos) => onCreateAndAddSub("home", f, l, pos)}
        goalieCount={homeGoalies}
      />

      {error && (
        <div className="panel-bare p-3 text-loss text-[13px]">{error}</div>
      )}

      {voiceChange && (
        <div
          key={voiceChange.at}
          role="status"
          className="fixed top-3 inset-x-3 md:left-auto md:w-[420px] z-40 flex items-center gap-3 rounded-[2px] border border-ice/50 bg-board-2 shadow-2xl pl-3 pr-1 py-1"
        >
          <span className="text-[12px] font-semibold tracking-[0.14em] text-ice shrink-0">MILKMAN</span>
          <span className="flex-1 min-w-0 text-[14px] text-ink leading-snug py-1.5">{voiceChange.text}</span>
          <button
            type="button"
            onClick={undoVoiceChange}
            className="shrink-0 min-h-[44px] px-3 font-semibold text-[13px] tracking-[0.1em] text-ice hover:text-ink"
          >
            UNDO
          </button>
        </div>
      )}

      <div data-checkin-actions className="sticky bottom-[calc(var(--bottom-nav-h)+12px)] md:bottom-3 z-10">
        <button
          type="button"
          disabled={!canStart}
          onClick={mode === "start" ? () => setConfirming(true) : onSubmit}
          className={`w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border transition-colors ${
            canStart
              ? "bg-ice text-board border-ice font-bold hover:brightness-110"
              : "bg-board-3 text-ink-faint border-rule cursor-not-allowed"
          }`}
        >
          {pending
            ? mode === "update"
              ? "Saving…"
              : "Starting…"
            : mode === "update"
              ? "Update Lineup"
              : "Start Game"}
        </button>
        {!canStart && !pending && (
          <p className="eyebrow text-ink-faint mt-2 text-center">
            {homeGoalies < 1 || awayGoalies < 1
              ? "Each team needs a goalie checked in"
              : "Each team needs at least one player"}
          </p>
        )}
      </div>
      {confirming && (
        <StartConfirm
          awayTeam={awayTeam.name}
          homeTeam={homeTeam.name}
          awayCount={away.filter((p) => checked.has(p.id)).length}
          homeCount={home.filter((p) => checked.has(p.id)).length}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onSubmit();
          }}
        />
      )}
    </div>
  );
}

function StartConfirm({
  awayTeam,
  homeTeam,
  awayCount,
  homeCount,
  onCancel,
  onConfirm,
}: {
  awayTeam: string;
  homeTeam: string;
  awayCount: number;
  homeCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // Portaled to <body>: page wrappers create stacking contexts that would
  // otherwise leave the bottom nav on top of this sheet.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex flex-col justify-end bg-board/80 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-confirm-title"
        className="bg-board-2 border-t border-rule-strong rounded-t-lg p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="start-confirm-title" className="font-semibold text-[18px] text-ink">
          Start {awayTeam} vs {homeTeam}?
        </h3>
        <p className="text-[15px] text-ink-dim">
          {awayCount} and {homeCount} players checked in. The game goes live and shows as in
          progress to everyone.
        </p>
        <button
          type="button"
          onClick={onConfirm}
          className="w-full min-h-[52px] font-semibold text-[18px] tracking-[0.06em] rounded-[2px] border bg-ice text-board border-ice font-bold hover:brightness-110"
        >
          Start Game
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="w-full min-h-[48px] font-semibold text-[15px] rounded-[2px] border border-rule text-ink-dim hover:text-ink"
        >
          Keep checking in
        </button>
      </div>
    </div>,
    document.body,
  );
}

function TeamRoster({
  team,
  side,
  players,
  checked,
  locked,
  flash,
  onToggle,
  addableSubs,
  onAddExistingSub,
  onCreateNewSub,
  goalieCount,
}: {
  team: Team;
  side: "home" | "away";
  players: CheckInPlayer[];
  checked: Set<string>;
  locked: Set<string>;
  /** Rows the Milkman just changed by voice, highlighted for a moment. */
  flash: ReadonlySet<string>;
  onToggle: (id: string) => void;
  addableSubs: { id: string; name: string }[];
  onAddExistingSub: (id: string, name: string, position: Position) => void;
  onCreateNewSub: (firstName: string, lastName: string, position: Position) => Promise<boolean>;
  goalieCount: number;
}) {
  const checkedCount = players.filter((p) => checked.has(p.id)).length;
  const sideLabel = side === "home" ? "Home" : "Away";
  return (
    <section className="panel p-3 sm:p-4 space-y-3">
      <header className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2 min-w-0">
          <span
            className="inline-block w-1 h-4 rounded-[1px] shrink-0 translate-y-[2px]"
            style={{ backgroundColor: team.color }}
            aria-hidden
          />
          <span className="font-semibold text-[18px] tracking-[0.06em] truncate">
            {team.name}
          </span>
          <span className="eyebrow text-[12px] text-ink-faint">{sideLabel}</span>
        </div>
        <span className="eyebrow text-[12px] text-ink-dim shrink-0">
          {checkedCount} in · {goalieCount} G
        </span>
      </header>

      <ul className="divide-y divide-rule">
        {players.map((p) => {
          const isChecked = checked.has(p.id);
          const isLocked = locked.has(p.id);
          return (
            <li key={p.id} className={`transition-colors duration-700 ${flash.has(p.id) ? "bg-ice/15" : ""}`}>
              <button
                type="button"
                onClick={() => onToggle(p.id)}
                aria-pressed={isChecked}
                disabled={isLocked && isChecked}
                title={isLocked ? "Has events recorded — undo events to remove" : undefined}
                className={`w-full min-h-[44px] py-2 px-1 flex items-center gap-3 text-left transition-colors ${
                  isChecked ? "text-ink" : "text-ink-faint"
                } ${isLocked && isChecked ? "cursor-not-allowed" : ""}`}
              >
                <span
                  className={`flex-shrink-0 w-5 h-5 rounded-[2px] border flex items-center justify-center text-[12px] font-mono ${
                    isChecked
                      ? "bg-ice text-board border-ice"
                      : "border-rule-strong"
                  }`}
                  aria-hidden
                >
                  {isChecked ? "✓" : ""}
                </span>
                <span className="digit text-[17px] leading-none w-7 shrink-0 text-ink tabular-nums">
                  {p.number ?? ""}
                </span>
                <span className="flex-1 truncate text-[14px]">{p.name}</span>
                {isLocked && (
                  <span className="eyebrow text-[12px] text-ink-faint" aria-hidden>🔒</span>
                )}
                {!p.isSub && (
                  <span
                    className={`eyebrow text-[12px] ${
                      p.availability === "in"
                        ? "text-ice"
                        : p.availability === "out"
                          ? "text-loss"
                          : "text-ink-faint"
                    }`}
                    title={
                      p.availability === "in"
                        ? "Marked themselves in"
                        : p.availability === "out"
                          ? "Marked themselves out"
                          : "No response"
                    }
                  >
                    {p.availability === "in" ? "IN" : p.availability === "out" ? "OUT" : "—"}
                  </span>
                )}
                <span
                  className={`eyebrow text-[12px] ${
                    p.position === "goalie" ? "text-ice" : "text-ink-faint"
                  }`}
                >
                  {posLabel(p.position)}
                </span>
                {p.isSub && (
                  <span className="eyebrow text-[12px] text-ink">SUB</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <SubControls
        addableSubs={addableSubs}
        onAddExistingSub={onAddExistingSub}
        onCreateNewSub={onCreateNewSub}
      />
    </section>
  );
}

export function SubControls({
  addableSubs,
  onAddExistingSub,
  onCreateNewSub,
}: {
  addableSubs: { id: string; name: string }[];
  onAddExistingSub: (id: string, name: string, position: Position) => void;
  onCreateNewSub: (firstName: string, lastName: string, position: Position) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<"closed" | "search" | "new">("closed");
  const [searchQuery, setSearchQuery] = useState("");
  // After picking a player from search, hold them while the user picks a position.
  const [pickedExisting, setPickedExisting] = useState<{ id: string; name: string } | null>(null);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [position, setPosition] = useState<Position>("forward");
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return addableSubs.slice(0, 8);
    return addableSubs.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8);
  }, [searchQuery, addableSubs]);

  if (mode === "closed") {
    return (
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setMode("search")}
          className="flex-1 min-h-[40px] eyebrow text-[12px] border border-rule rounded-[2px] hover:border-rule-strong hover:text-ink text-ink-dim"
        >
          + Add sub
        </button>
        <button
          type="button"
          onClick={() => setMode("new")}
          className="flex-1 min-h-[40px] eyebrow text-[12px] border border-rule rounded-[2px] hover:border-rule-strong hover:text-ink text-ink-dim"
        >
          + New sub
        </button>
      </div>
    );
  }

  if (mode === "search") {
    if (pickedExisting) {
      return (
        <div className="space-y-2 panel-bare p-3">
          <div className="text-[14px] text-ink">
            Position for <span className="font-semibold">{pickedExisting.name}</span>
          </div>
          <div className="flex gap-1">
            {(["forward", "defense", "goalie"] as Position[]).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => {
                  onAddExistingSub(pickedExisting.id, pickedExisting.name, pos);
                  setMode("closed");
                  setSearchQuery("");
                  setPickedExisting(null);
                }}
                className="flex-1 min-h-[40px] eyebrow text-[12px] border border-rule rounded-[2px] hover:border-rule-strong hover:text-ink text-ink-dim"
              >
                {posLabel(pos)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPickedExisting(null)}
            className="eyebrow text-[12px] text-ink-dim hover:text-ink min-h-[40px] w-full"
          >
            Cancel
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-2 panel-bare p-3">
        <div className="flex items-center gap-2">
          <input
            autoFocus
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search players…"
            className="flex-1 min-h-[40px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[14px] text-ink placeholder:text-ink-faint"
          />
          <button
            type="button"
            onClick={() => {
              setMode("closed");
              setSearchQuery("");
            }}
            className="eyebrow text-[12px] text-ink-dim hover:text-ink min-h-[40px] px-2"
          >
            Cancel
          </button>
        </div>
        <ul className="space-y-1">
          {filtered.length === 0 ? (
            <li className="eyebrow text-[12px] text-ink-faint">No matches</li>
          ) : (
            filtered.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setPickedExisting(p)}
                  className="w-full min-h-[40px] text-left px-2 text-[14px] text-ink hover:bg-board-3 rounded-[2px]"
                >
                  {p.name}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    );
  }

  // mode === "new"
  return (
    <div className="space-y-2 panel-bare p-3">
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          placeholder="First name"
          className="min-h-[40px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[14px] text-ink placeholder:text-ink-faint"
        />
        <input
          type="text"
          value={last}
          onChange={(e) => setLast(e.target.value)}
          placeholder="Last name"
          className="min-h-[40px] bg-board-2 border border-rule-strong rounded-[2px] px-2 text-[14px] text-ink placeholder:text-ink-faint"
        />
      </div>
      <div className="flex gap-1">
        {(["forward", "defense", "goalie"] as Position[]).map((pos) => (
          <button
            key={pos}
            type="button"
            onClick={() => setPosition(pos)}
            aria-pressed={position === pos}
            className={`flex-1 min-h-[40px] eyebrow text-[12px] border rounded-[2px] ${
              position === pos
                ? "bg-board-3 text-ink border-rule-strong"
                : "border-rule text-ink-dim"
            }`}
          >
            {posLabel(pos)}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || !first.trim() || !last.trim()}
          onClick={async () => {
            setBusy(true);
            const ok = await onCreateNewSub(first, last, position);
            setBusy(false);
            if (ok) {
              setMode("closed");
              setFirst("");
              setLast("");
              setPosition("forward");
            }
          }}
          // Not `.eyebrow`: that class is unlayered CSS, so its color beats any
          // Tailwind text-* utility and left this label gray-on-cyan.
          className="flex-1 min-h-[40px] text-[12px] font-semibold uppercase tracking-[0.08em] bg-ice text-board rounded-[2px] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? "Adding…" : "Add"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("closed");
            setFirst("");
            setLast("");
          }}
          className="eyebrow text-[12px] text-ink-dim hover:text-ink min-h-[40px] px-3"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function posLabel(p: Position): string {
  if (p === "forward") return "FWD";
  if (p === "defense") return "DEF";
  return "G";
}
