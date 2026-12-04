// Synthesized walkie-talkie chirps for the voice scorekeeper. Played locally
// through the Web Audio API, not from a trademarked Nextel/Motorola sample.
// The published mic track does not include this graph; press() still waits
// until the open chirp finishes before unmuting, so the phone speaker cannot
// bleed into STT.

export const CHIRP_STORAGE_KEY = "moth-voice-chirp";

export function chirpsEnabledFrom(storage: { getItem(k: string): string | null } | null | undefined): boolean {
  if (!storage) return true;
  return storage.getItem(CHIRP_STORAGE_KEY) !== "0";
}

export function setChirpsEnabledIn(storage: { setItem(k: string, v: string): void }, on: boolean) {
  storage.setItem(CHIRP_STORAGE_KEY, on ? "1" : "0");
}

export function chirpsEnabled(): boolean {
  if (typeof localStorage === "undefined") return true;
  return chirpsEnabledFrom(localStorage);
}

export function setChirpsEnabled(on: boolean) {
  if (typeof localStorage === "undefined") return;
  setChirpsEnabledIn(localStorage, on);
}

let ctx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!ctx || ctx.state === "closed") ctx = new AudioContext();
  return ctx;
}

// Create or resume the AudioContext. Must run inside a user gesture on iOS.
// Safari also parks it in "interrupted" when the mic or another audio element
// takes over the audio session, so resume from anything but "running".
export async function unlockChirps(): Promise<void> {
  if (typeof AudioContext === "undefined") return;
  const ac = getCtx();
  if (ac.state !== "running") await ac.resume().catch(() => {});
}

function tone(
  ac: AudioContext,
  freq: number,
  start: number,
  dur: number,
  gain: number,
  type: OscillatorType,
) {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + 0.008);
  g.gain.setValueAtTime(gain, start + Math.max(0.01, dur - 0.012));
  g.gain.linearRampToValueAtTime(0, start + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Open: two short square beeps around 2 kHz. Close: a softer, lower pair of sines.
export async function playChirp(kind: "open" | "close"): Promise<void> {
  if (!chirpsEnabled()) return;
  if (typeof AudioContext === "undefined") return;
  await unlockChirps();
  const ac = getCtx();
  const t0 = ac.currentTime + 0.01;
  if (kind === "open") {
    tone(ac, 2100, t0, 0.06, 0.16, "square");
    tone(ac, 1850, t0 + 0.1, 0.06, 0.16, "square");
    // Include a short pad so the phone speaker can finish before the mic opens.
    await wait(260);
  } else {
    tone(ac, 1400, t0, 0.05, 0.08, "sine");
    tone(ac, 1100, t0 + 0.08, 0.06, 0.07, "sine");
    await wait(160);
  }
}
