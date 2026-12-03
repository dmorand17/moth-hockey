import { describe, expect, test } from "bun:test";
import {
  resolvePenaltyType,
  resolvePlayer,
  resolveTeam,
  splitNumber,
  type VoicePlayer,
} from "./resolve";

const p = (id: string, name: string, number: number | null, position: VoicePlayer["position"] = "forward"): VoicePlayer => ({
  id,
  name,
  number,
  position,
});

const blue: VoicePlayer[] = [
  p("b1", "Doug Morand", 12),
  p("b2", "Matt Avenia", 7),
  p("b3", "Matt Smith", 22),
  p("b4", "Cory Smith", null),
  p("b5", "Iggy Iglesias", 30, "goalie"),
  p("b6", "Berto Biosella", null),
];

const name = (r: ReturnType<typeof resolvePlayer>) => (r.kind === "match" ? r.value.name : r.kind);

describe("splitNumber", () => {
  test("reads digits, #, and spoken numbers", () => {
    expect(splitNumber("12").number).toBe(12);
    expect(splitNumber("#7").number).toBe(7);
    expect(splitNumber("number twelve").number).toBe(12);
    expect(splitNumber("twenty two").number).toBe(22);
    expect(splitNumber("twenty-two").number).toBe(22);
    expect(splitNumber("number 7 Avenia")).toEqual({ number: 7, words: ["avenia"] });
  });
});

describe("resolvePlayer", () => {
  test("matches by jersey number", () => {
    expect(name(resolvePlayer("12", blue))).toBe("Doug Morand");
    expect(name(resolvePlayer("number twenty two", blue))).toBe("Matt Smith");
  });

  test("matches by last name, first name, and full name", () => {
    expect(name(resolvePlayer("Morand", blue))).toBe("Doug Morand");
    expect(name(resolvePlayer("Avenia", blue))).toBe("Matt Avenia");
    expect(name(resolvePlayer("Berto", blue))).toBe("Berto Biosella");
    expect(name(resolvePlayer("Cory Smith", blue))).toBe("Cory Smith");
  });

  test("tolerates STT misspellings", () => {
    expect(name(resolvePlayer("Moran", blue))).toBe("Doug Morand");
    expect(name(resolvePlayer("Biosela", blue))).toBe("Berto Biosella");
    expect(name(resolvePlayer("Avenya", blue))).toBe("Matt Avenia");
  });

  test("returns ambiguity instead of guessing", () => {
    const smith = resolvePlayer("Smith", blue);
    expect(smith.kind).toBe("ambiguous");
    if (smith.kind === "ambiguous") expect(smith.candidates.map((c) => c.id).sort()).toEqual(["b3", "b4"]);
    const matt = resolvePlayer("Matt", blue);
    expect(matt.kind).toBe("ambiguous");
  });

  test("number plus name narrows the match", () => {
    expect(name(resolvePlayer("22 Smith", blue))).toBe("Matt Smith");
  });

  test("a misheard number falls back to the name", () => {
    expect(name(resolvePlayer("99 Avenia", blue))).toBe("Matt Avenia");
  });

  test("unknown references resolve to none", () => {
    expect(resolvePlayer("Gretzky", blue).kind).toBe("none");
    expect(resolvePlayer("44", blue).kind).toBe("none");
  });
});

describe("resolveTeam", () => {
  const home = { id: "h", name: "Blue" };
  const away = { id: "a", name: "Yellow" };
  test("by color, home/away, and near-miss", () => {
    expect(resolveTeam("blue", home, away)).toEqual({ kind: "match", value: home });
    expect(resolveTeam("the yellow team", home, away)).toEqual({ kind: "match", value: away });
    expect(resolveTeam("home", home, away)).toEqual({ kind: "match", value: home });
    expect(resolveTeam("away", home, away)).toEqual({ kind: "match", value: away });
    expect(resolveTeam("yelow", home, away)).toEqual({ kind: "match", value: away });
    expect(resolveTeam("green", home, away).kind).toBe("none");
  });
});

describe("resolvePenaltyType", () => {
  test("maps spoken penalties to PENALTY_TYPES", () => {
    expect(resolvePenaltyType("tripping").type).toBe("tripping");
    expect(resolvePenaltyType("trip").type).toBe("tripping");
    expect(resolvePenaltyType("high stick").type).toBe("high_sticking");
    expect(resolvePenaltyType("high-sticking").type).toBe("high_sticking");
    expect(resolvePenaltyType("cross check").type).toBe("cross_checking");
    expect(resolvePenaltyType("hooked him").type).toBe("hooking");
  });

  test("anything else is other, keeping the words", () => {
    expect(resolvePenaltyType("too many men")).toEqual({ type: "other", other: "too many men" });
  });
});
