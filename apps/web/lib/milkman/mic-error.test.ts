import { expect, test } from "bun:test";
import { startErrorMessage } from "./mic-error";

const domError = (name: string) => Object.assign(new Error("raw browser text"), { name });

test("a blocked microphone says how to allow it", () => {
  expect(startErrorMessage(domError("NotAllowedError"))).toBe(
    "Microphone blocked. Allow it in your browser's site settings, then tap Start again.",
  );
});

test("no microphone says so", () => {
  expect(startErrorMessage(domError("NotFoundError"))).toBe("No microphone found. Plug one in or use your phone.");
});

test("our own messages pass through; anything else is generic", () => {
  expect(startErrorMessage(new Error("Sign in to ask the Milkman."))).toBe("Sign in to ask the Milkman.");
  expect(startErrorMessage("boom")).toBe("Couldn't start the Milkman.");
});
