// The dispatch metadata the app's token route attaches (see MilkmanMetadata in
// lib/milkman/config.ts in the app). Always comes from a signed-in user.

export type MilkmanMetadata = {
  userId: string;
  playerId: string | null;
  playerName: string | null;
  /** Signed pass the data routes verify. Forwarded as a bearer token. */
  toolPass: string;
  /** Base URL of the app's read-only routes, e.g. https://site/api/milkman/tools */
  toolsUrl: string;
};

export function parseMetadata(raw: string | undefined): MilkmanMetadata | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<MilkmanMetadata>;
    if (typeof m.userId !== 'string' || typeof m.toolPass !== 'string' || typeof m.toolsUrl !== 'string') return null;
    if (!/^https?:\/\//.test(m.toolsUrl)) return null;
    return {
      userId: m.userId,
      playerId: typeof m.playerId === 'string' ? m.playerId : null,
      playerName: typeof m.playerName === 'string' ? m.playerName : null,
      toolPass: m.toolPass,
      toolsUrl: m.toolsUrl.replace(/\/+$/, ''),
    };
  } catch {
    return null;
  }
}
