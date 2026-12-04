export type PositionFilter = "all" | "forward" | "defense";
export type KindFilter = "all" | "regular" | "playoff";

const POSITION_LABEL: Record<Exclude<PositionFilter, "all">, string> = {
  forward: "Forwards",
  defense: "Defense",
};
const KIND_LABEL: Record<Exclude<KindFilter, "all">, string> = {
  regular: "Regular season",
  playoff: "Playoffs",
};

/** The short summary on the /stats "Filter" button, e.g. "Defense · Playoffs · Bruisers". */
export function statsFilterSummary({
  position,
  kind,
  teamId,
  showKind,
  teams,
}: {
  position: PositionFilter;
  kind: KindFilter;
  teamId: string;
  showKind: boolean;
  teams: { id: string; name: string }[];
}): string {
  const parts: string[] = [];
  if (position !== "all") parts.push(POSITION_LABEL[position]);
  if (showKind && kind !== "all") parts.push(KIND_LABEL[kind]);
  if (teamId !== "all") {
    const team = teams.find((t) => t.id === teamId);
    if (team) parts.push(team.name);
  }
  return parts.length ? parts.join(" · ") : "All";
}
