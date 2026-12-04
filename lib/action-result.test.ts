import { describe, expect, test, spyOn } from "bun:test";
import { dbFail } from "./action-result";

describe("dbFail", () => {
  test("hides the raw database message from the user", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const res = dbFail({ message: 'duplicate key value violates unique constraint "x"' });
    expect(res.ok).toBe(false);
    expect(res.error).not.toContain("duplicate key");
    expect(res.error).toBe("Couldn't save that. Try again, and reload the page if it keeps failing.");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test("names what failed", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    expect(dbFail({ message: "x" }, "load the game").error).toStartWith("Couldn't load the game.");
    log.mockRestore();
  });
});
