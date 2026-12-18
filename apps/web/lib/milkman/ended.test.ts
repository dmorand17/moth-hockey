import { describe, expect, test } from "bun:test";
import { doneLine, endedMessage } from "./ended";

describe("endedMessage", () => {
  test("names each way a session ends", () => {
    expect(endedMessage("idle")).toBe("Ended after 30 seconds of quiet.");
    expect(endedMessage("max duration")).toBe("Ended at the 3-minute limit.");
    expect(endedMessage("user said goodbye")).toBe("You said bye.");
    expect(endedMessage("you")).toBe("You ended the call.");
    expect(endedMessage("connection")).toBe("Lost the connection.");
  });

  test("an unknown agent reason still says the call is over", () => {
    expect(endedMessage("session closed: error")).toBe("The Milkman hung up.");
    expect(endedMessage(undefined)).toBe("The Milkman hung up.");
  });
});

describe("doneLine", () => {
  test("keeps what changed something", () => {
    expect(doneLine("milkman.navigate", { ok: true, say: "Opened stats." })).toBe("Opened stats.");
    expect(doneLine("milkman.confirm", { ok: true, say: "Marked you out for Tue vs Giants." })).toBe(
      "Marked you out for Tue vs Giants.",
    );
    expect(doneLine("milkman.checkin.set", { ok: true, say: "12 Morand out for Blue." })).toBe("12 Morand out for Blue.");
    expect(doneLine("milkman.checkin.addSub", { ok: true, say: "Jordan Lee in for Blue." })).toBe("Jordan Lee in for Blue.");
  });

  test("a check-in screen 'mark me out' changes the row directly, so it counts", () => {
    expect(doneLine("milkman.availability.prepare", { ok: true, say: "You're out for Blue." })).toBe("You're out for Blue.");
  });

  test("drops reads, prepared-but-unconfirmed writes, no-ops and failures", () => {
    expect(doneLine("milkman.checkin.read", { ok: true, say: "Blue has 9 in." })).toBeNull();
    expect(doneLine("milkman.availability.prepare", { ok: true, say: "Mark you out for Tue.", pendingId: "p1" })).toBeNull();
    expect(doneLine("milkman.checkin.set", { ok: true, say: "Garvin is already in for Blue." })).toBeNull();
    expect(doneLine("milkman.confirm", { ok: false, error: "Nothing to confirm." })).toBeNull();
    expect(doneLine("milkman.cancel", { ok: true, say: "Cancelled." })).toBeNull();
  });
});
