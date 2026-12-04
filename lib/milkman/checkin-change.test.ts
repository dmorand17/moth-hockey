import { describe, expect, test } from "bun:test";
import { describeChange } from "./checkin-change";

const players = [
  { id: "a", name: "Garvin Smith" },
  { id: "b", name: "Jo Park" },
  { id: "c", name: "Jordan Lee" },
];

describe("describeChange", () => {
  test("names who went out and who came in", () => {
    expect(describeChange(new Set(["a"]), new Set(["b"]), players)).toEqual({
      ids: ["a", "b"],
      text: "Garvin Smith → OUT, Jo Park → IN",
    });
  });

  test("a new sub is marked as a sub", () => {
    expect(describeChange(new Set(), new Set(["c"]), players, new Set(["c"]))).toEqual({
      ids: ["c"],
      text: "Jordan Lee → IN (sub)",
    });
  });

  test("no change is null", () => {
    expect(describeChange(new Set(["a"]), new Set(["a"]), players)).toBeNull();
  });
});
