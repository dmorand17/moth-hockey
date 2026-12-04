// The Milkman panel's intro bubble: the same line the Milkman speaks
// (agent-milkman instructions.greeting), then what you can ask, with an example
// each. Only members linked to a player can mark in or out and post, and only
// scorekeepers and admins run check-in.
export type IntroItem = { label: string; example: string };

export function milkmanIntro({ firstName, canScore }: { firstName: string | null; canScore: boolean }): {
  greeting: string;
  items: IntroItem[];
} {
  const items: IntroItem[] = [
    { label: "Standings, schedule, stats and rosters", example: "Who leads in goals?" },
    { label: "Open a page", example: "Open the standings" },
  ];
  if (firstName) {
    items.push(
      { label: "Mark you in or out of your next game", example: "Mark me out" },
      { label: "Post to the board", example: "Post: good game tonight" },
    );
  }
  if (canScore) items.push({ label: "Run check-in on a game's check-in screen", example: "Garvin's out" });
  return { greeting: `Hey${firstName ? ` ${firstName}` : ""}, Virtual Milkman here. What can I do for you?`, items };
}
