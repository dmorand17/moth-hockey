import { describe, expect, test } from "bun:test";
import { CHIRP_STORAGE_KEY, chirpsEnabledFrom, setChirpsEnabledIn } from "./chirp";

describe("chirp mute preference", () => {
  test("defaults to on, and treats only \"0\" as muted", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(chirpsEnabledFrom(null)).toBe(true);
    expect(chirpsEnabledFrom(storage)).toBe(true);
    setChirpsEnabledIn(storage, false);
    expect(store.get(CHIRP_STORAGE_KEY)).toBe("0");
    expect(chirpsEnabledFrom(storage)).toBe(false);
    setChirpsEnabledIn(storage, true);
    expect(chirpsEnabledFrom(storage)).toBe(true);
  });
});
