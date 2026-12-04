"use client";

// The live game's lineup, shown in a sheet over the scoring screen so the voice
// session stays connected. Every toggle saves at once through the same actions
// voice uses (addToLineup / removeFromLineup), then refreshes the route: the
// sheet keeps no copy of the lineup, so a voice change shows up here too.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addToLineup, createNewSub, removeFromLineup } from "@/app/score/[gameId]/actions";
import { SubControls, type Position } from "@/components/RosterCheckIn";
import type { ActionResult } from "@/lib/action-result";

export type LineupPlayer = { id: string; name: string; position: Position; isSub?: boolean; number?: number | null };
type Team = { id: string; name: string; color: string };
type Side = { team: Team; lineup: LineupPlayer[]; bench: LineupPlayer[] };

export function LineupEditor({
  gameId,
  away,
  home,
  lockedIds,
  addable,
}: {
  gameId: string;
  away: Side;
  home: Side;
  lockedIds: Set<string>;
  addable: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ teamId: string; text: string } | null>(null);

  const run = async (teamId: string, id: string, fn: () => Promise<ActionResult>) => {
    setBusyId(id);
    setError(null);
    let res: ActionResult;
    try {
      res = await fn();
    } catch (e) {
      console.error("lineup change failed", e);
      res = { ok: false, error: "Couldn't save that. Reload the page and try again." };
    }
    setBusyId(null);
    if (res.ok) router.refresh();
    else setError({ teamId, text: res.error });
    return res.ok;
  };

  const inLineup = new Set([...home.lineup, ...away.lineup].map((p) => p.id));
  const subPool = addable.filter((p) => !inLineup.has(p.id));

  return (
    <>
      {[away, home].map(({ team, lineup, bench }) => (
        <section key={team.id} className="panel p-3 space-y-2">
          <header className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2 min-w-0">
              <span
                className="inline-block w-1 h-4 rounded-[1px] shrink-0 translate-y-[2px]"
                style={{ backgroundColor: team.color }}
                aria-hidden
              />
              <span className="font-semibold text-[17px] tracking-[0.06em] truncate">{team.name}</span>
            </div>
            <span className="eyebrow text-[10px] text-ink-dim shrink-0">
              {lineup.length} in · {lineup.filter((p) => p.position === "goalie").length} G
            </span>
          </header>
          <ul className="divide-y divide-rule">
            {[...lineup.map((p) => ({ p, isIn: true })), ...bench.map((p) => ({ p, isIn: false }))].map(({ p, isIn }) => {
              const locked = isIn && lockedIds.has(p.id);
              const busy = busyId === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isIn}
                    disabled={locked || busyId !== null}
                    title={locked ? "Has events recorded. Undo them to take this player out." : undefined}
                    onClick={() =>
                      void run(team.id, p.id, () =>
                        isIn
                          ? removeFromLineup({ gameId, playerId: p.id })
                          : addToLineup({ gameId, teamId: team.id, playerId: p.id, position: p.position }),
                      )
                    }
                    className={`w-full min-h-[44px] py-2 px-1 flex items-center gap-3 text-left ${
                      isIn ? "text-ink" : "text-ink-faint"
                    } ${busy ? "animate-pulse" : ""} disabled:cursor-not-allowed`}
                  >
                    <span
                      className={`shrink-0 w-9 h-5 rounded-full border relative transition-colors ${
                        isIn ? "bg-ice border-ice" : "border-rule-strong"
                      }`}
                      aria-hidden
                    >
                      <span
                        className={`absolute top-[2px] w-3.5 h-3.5 rounded-full transition-all ${
                          isIn ? "left-[18px] bg-board" : "left-[2px] bg-ink-faint"
                        }`}
                      />
                    </span>
                    <span className="digit text-[17px] leading-none w-7 shrink-0 text-ink tabular-nums">{p.number ?? ""}</span>
                    <span className="flex-1 truncate text-[14px]">{p.name}</span>
                    {locked && (
                      <span className="eyebrow text-[10px] text-ink-faint" aria-hidden>
                        🔒
                      </span>
                    )}
                    <span className={`eyebrow text-[10px] ${p.position === "goalie" ? "text-ice" : "text-ink-faint"}`}>
                      {p.position === "goalie" ? "G" : p.position === "defense" ? "D" : "F"}
                    </span>
                    {p.isSub && <span className="eyebrow text-[10px] text-goal">SUB</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {error?.teamId === team.id && (
            <p role="alert" className="text-[13px] text-goal">
              {error.text}
            </p>
          )}
          <SubControls
            addableSubs={subPool}
            onAddExistingSub={(id, _name, position) =>
              void run(team.id, id, () => addToLineup({ gameId, teamId: team.id, playerId: id, position }))
            }
            onCreateNewSub={async (firstName, lastName, position) => {
              setError(null);
              const created = await createNewSub({ firstName, lastName, position });
              if (!created.ok) {
                setError({ teamId: team.id, text: created.error });
                return false;
              }
              return run(team.id, created.player.id, () =>
                addToLineup({ gameId, teamId: team.id, playerId: created.player.id, position }),
              );
            }}
          />
        </section>
      ))}
    </>
  );
}
