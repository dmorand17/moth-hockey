export type ActionResult =
  // id: the row a write created, when the caller may want to undo it.
  | { ok: true; message?: string; id?: string }
  | { ok: false; error: string };

export const ok = (message?: string): ActionResult => ({ ok: true, message });
export const fail = (error: string): ActionResult => ({ ok: false, error });

// A database error becomes a sentence a scorekeeper can act on; the raw
// Postgres/PostgREST text goes to the server log, not the screen.
export function dbFail(err: { message: string }, doing = "save that"): { ok: false; error: string } {
  console.error(`db error while trying to ${doing}:`, err.message);
  return { ok: false, error: `Couldn't ${doing}. Try again, and reload the page if it keeps failing.` };
}
