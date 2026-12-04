import { describe, expect, test } from "bun:test";
import { statsFilterSummary } from "./stats-filter";

const teams = [{ id: "t1", name: "Bruisers" }];

describe("statsFilterSummary", () => {
  test("names the default game kind when nothing else is set", () => {
    expect(statsFilterSummary({ position: "all", kind: "regular", teamId: "all", showKind: true, teams })).toBe(
      "Regular season",
    );
  });

  test("says All when every filter is open", () => {
    expect(statsFilterSummary({ position: "all", kind: "all", teamId: "all", showKind: true, teams })).toBe("All");
  });

  test("joins every active filter", () => {
    expect(
      statsFilterSummary({ position: "defense", kind: "playoff", teamId: "t1", showKind: true, teams }),
    ).toBe("Defense · Playoffs · Bruisers");
  });

  test("ignores game kind when the season has no game filter", () => {
    expect(statsFilterSummary({ position: "forward", kind: "regular", teamId: "all", showKind: false, teams })).toBe(
      "Forwards",
    );
  });
});
