// The check-in screen (components/RosterCheckIn, start mode) registers a bridge
// here while it's open, so the Milkman's RPC handlers can read and change its
// unsaved ticks. One screen at a time: the last registration wins, and each
// unregister only clears its own.
import type { CheckInState } from "./checkin";

export type CheckInBridge = {
  read(): CheckInState;
  apply(next: CheckInState): void;
  /** True when the ticks or subs differ from when the screen opened. */
  dirty(): boolean;
};

let active: CheckInBridge | null = null;

export function registerCheckIn(b: CheckInBridge): () => void {
  active = b;
  return () => {
    if (active === b) active = null;
  };
}

export function activeCheckIn(): CheckInBridge | null {
  return active;
}
