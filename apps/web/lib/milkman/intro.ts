// The Milkman panel's intro bubble: the same line the Milkman speaks
// (apps/agents/milkman instructions.greeting), then what you can ask, with an example
// each: three bullets at most for members. Only members linked to a player can
// mark in or out and post, and only scorekeepers and admins run check-in.
/** `tap`: the example can be tapped to start a call with it (reads, page opens, and writes the Milkman confirms). */
export type IntroItem = { label: string; example: string; tap?: boolean };

export function milkmanIntro({ firstName, canScore }: { firstName: string | null; canScore: boolean }): {
  greeting: string;
  items: IntroItem[];
} {
  const items: IntroItem[] = [
    { label: "Standings, schedule, stats and rosters", example: "Who leads in goals?", tap: true },
    { label: "Open a page", example: "Open the standings", tap: true },
  ];
  if (firstName) {
    items.push({ label: "Mark you in or out of your next game, or post to the board", example: "Mark me out", tap: true });
  }
  if (canScore) items.push({ label: "Check players in before a game", example: "Garvin's out" });
  return { greeting: `Hey${firstName ? ` ${firstName}` : ""}, the Milkman here. What can I do for you?`, items };
}
