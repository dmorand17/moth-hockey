// The app's token route dispatches the agent with JSON metadata
// `{ gameId, userId }` (app/api/voice/token/route.ts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DispatchInfo = { gameId: string | null; userId: string | null };

/** Never throws; a missing or malformed field becomes null. */
export function parseDispatchMetadata(metadata: string | undefined): DispatchInfo {
  let raw: unknown;
  try {
    raw = JSON.parse(metadata ?? '');
  } catch {
    return { gameId: null, userId: null };
  }
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const uuid = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);
  return { gameId: uuid(obj.gameId), userId: uuid(obj.userId) };
}
