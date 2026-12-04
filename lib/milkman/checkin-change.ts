// What a Milkman voice command changed on the check-in list, for the screen to
// highlight the rows and offer an undo (components/RosterCheckIn.tsx).

export type CheckInChange = { ids: string[]; text: string };

/** Players whose tick changed between `before` and `after`, in list order; `newIds` are subs just added. */
export function describeChange(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  players: { id: string; name: string }[],
  newIds: ReadonlySet<string> = new Set(),
): CheckInChange | null {
  const changed = players.filter((p) => before.has(p.id) !== after.has(p.id));
  if (changed.length === 0) return null;
  return {
    ids: changed.map((p) => p.id),
    text: changed
      .map((p) => `${p.name} → ${after.has(p.id) ? "IN" : "OUT"}${newIds.has(p.id) ? " (sub)" : ""}`)
      .join(", "),
  };
}
