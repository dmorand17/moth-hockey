import { describe, expect, test } from "bun:test";
import { normalizeSignInCode } from "./sign-in-code";

describe("normalizeSignInCode", () => {
  test("six digits", () => expect(normalizeSignInCode("123456")).toBe("123456"));
  test("spaces, dashes and padding are dropped", () => {
    expect(normalizeSignInCode(" 123 456 ")).toBe("123456");
    expect(normalizeSignInCode("123-456")).toBe("123456");
  });
  test("longer project-configured codes", () => expect(normalizeSignInCode("12345678")).toBe("12345678"));
  test("too short, too long or not digits", () => {
    expect(normalizeSignInCode("12345")).toBeNull();
    expect(normalizeSignInCode("12345678901")).toBeNull();
    expect(normalizeSignInCode("12345a")).toBeNull();
    expect(normalizeSignInCode("")).toBeNull();
  });
});
