// The Milkman panel's intro bubble. Same rule as the spoken greeting
// (agent-milkman instructions.greeting): only members linked to a player can
// mark in or out and post, and only scorekeepers and admins run check-in.
export function milkmanIntro({ firstName, canScore }: { firstName: string | null; canScore: boolean }): string[] {
  const lines = [`Hey${firstName ? ` ${firstName}` : ""}, I'm the Milkman. Ask me about standings, the schedule, stats or rosters.`];
  if (firstName) lines.push("I can mark you in or out of your next game, or post to the board.");
  if (canScore) lines.push("On a game's check-in screen, I can run check-in with you.");
  return lines;
}
