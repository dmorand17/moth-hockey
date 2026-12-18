import { describe, expect, test } from "bun:test";
import { nameScore, normalize, phoneticKey, resolvePlayer, resolveTeam } from "./resolve";

const teams = [
  { id: "t1", name: "Frost Giants", slug: "frost-giants" },
  { id: "t2", name: "Yellow", slug: "yellow" },
  { id: "t3", name: "Blue Jackets", slug: "blue-jackets" },
  { id: "t4", name: "Blue Line Bandits", slug: "blue-line-bandits" },
];
const players = [
  { id: "p1", first_name: "John", last_name: "Smith" },
  { id: "p2", first_name: "Jon", last_name: "Smyth" },
  { id: "p3", first_name: "Maria", last_name: "Gonzalez" },
  { id: "p4", first_name: "Doug", last_name: "Morand" },
  { id: "p5", first_name: "Dana", last_name: "Morand" },
];

describe("normalize", () => {
  test("lowercases, strips accents and punctuation", () => {
    expect(normalize("  Zoë O'Brien-Lee ")).toBe("zoe obrien lee");
  });
});

describe("phoneticKey", () => {
  test("matches common mishearings", () => {
    expect(phoneticKey("smith")).toBe(phoneticKey("smyth"));
    expect(phoneticKey("john")).toBe(phoneticKey("jon"));
    expect(phoneticKey("chris")).toBe(phoneticKey("kris"));
  });
});

describe("resolveTeam", () => {
  test("exact and article-padded names match", () => {
    expect(resolveTeam("Frost Giants", teams)).toMatchObject({ status: "match", item: { id: "t1" } });
    expect(resolveTeam("the frost giants team", teams)).toMatchObject({ status: "match", item: { id: "t1" } });
  });
  test("partial and singular forms match", () => {
    expect(resolveTeam("giants", teams)).toMatchObject({ status: "match", item: { id: "t1" } });
    expect(resolveTeam("giant", teams)).toMatchObject({ status: "match", item: { id: "t1" } });
    expect(resolveTeam("yellow", teams)).toMatchObject({ status: "match", item: { id: "t2" } });
  });
  test("typos match", () => {
    expect(resolveTeam("frozt giants", teams)).toMatchObject({ status: "match", item: { id: "t1" } });
  });
  test("a shared word is ambiguous", () => {
    const r = resolveTeam("blue", teams);
    expect(r.status).toBe("ambiguous");
    if (r.status === "ambiguous") expect(r.items.map((t) => t.id).sort()).toEqual(["t3", "t4"]);
  });
  test("unknown names don't match", () => {
    expect(resolveTeam("penguins", teams).status).toBe("none");
    expect(resolveTeam("", teams).status).toBe("none");
  });
});

describe("resolvePlayer", () => {
  test("full name beats the similar one", () => {
    expect(resolvePlayer("John Smith", players)).toMatchObject({ status: "match", item: { id: "p1" } });
    expect(resolvePlayer("Jon Smyth", players)).toMatchObject({ status: "match", item: { id: "p2" } });
  });
  test("a last name shared by two players is ambiguous", () => {
    const r = resolvePlayer("Morand", players);
    expect(r.status).toBe("ambiguous");
  });
  test("a unique last name or first name matches", () => {
    expect(resolvePlayer("gonzalez", players)).toMatchObject({ status: "match", item: { id: "p3" } });
    expect(resolvePlayer("maria", players)).toMatchObject({ status: "match", item: { id: "p3" } });
  });
  test("phonetic misspelling resolves", () => {
    expect(resolvePlayer("Gonzales", players)).toMatchObject({ status: "match", item: { id: "p3" } });
  });
  test("nameScore is zero when a word has no home", () => {
    expect(nameScore("John Zzzz", "John Smith")).toBe(0);
  });
});
