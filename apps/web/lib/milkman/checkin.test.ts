import { describe, expect, test } from "bun:test";
import { addSub, setOwnStatus, setStatus, summary, type CheckInState } from "./checkin";

function state(over: Partial<CheckInState> = {}): CheckInState {
  return {
    home: {
      team: { id: "blue", name: "Blue" },
      players: [
        { id: "doug", name: "Doug Morand", number: 12, position: "forward", isSub: false },
        { id: "garvin", name: "Mike Garvin", number: 9, position: "defense", isSub: false },
        { id: "iggy", name: "Iggy Iglesias", number: 30, position: "goalie", isSub: false },
        { id: "pace", name: "Nick Pace", number: 22, position: "defense", isSub: false },
      ],
    },
    away: {
      team: { id: "yellow", name: "Yellow" },
      players: [
        { id: "nick2", name: "Nick Odierno", number: 12, position: "forward", isSub: false },
        { id: "joon", name: "Joon Park", number: 1, position: "goalie", isSub: false },
        { id: "sub1", name: "Ali Sub", number: null, position: "forward", isSub: true },
      ],
    },
    checked: new Set(["doug", "garvin", "iggy", "nick2", "joon", "sub1"]),
    addable: [
      { id: "jordan", name: "Jordan Lee" },
      { id: "chris", name: "Chris Hall" },
    ],
    ...over,
  };
}

describe("setStatus", () => {
  test("takes a player out and says who", () => {
    const r = setStatus(state(), { team: null, player: "Garvin", status: "out" });
    expect(r.next?.checked.has("garvin")).toBe(false);
    expect(r.reply).toEqual({ ok: true, say: "9 Garvin out for Blue." });
  });

  test("puts an unticked player in", () => {
    const r = setStatus(state(), { team: "blue", player: "Pace", status: "in" });
    expect(r.next?.checked.has("pace")).toBe(true);
    expect(r.reply).toEqual({ ok: true, say: "22 Pace in for Blue." });
  });

  test("never mutates the input", () => {
    const s = state();
    setStatus(s, { team: null, player: "Garvin", status: "out" });
    expect(s.checked.has("garvin")).toBe(true);
  });

  test("asks which team when the number is on both, and changes nothing", () => {
    const r = setStatus(state(), { team: null, player: "twelve", status: "out" });
    expect(r.next).toBeNull();
    expect(r.reply.ok).toBe(false);
    const ask = "ask" in r.reply ? r.reply.ask : "";
    expect(ask).toContain("Blue");
    expect(ask).toContain("Yellow");
  });

  test("with the team said, the number is enough", () => {
    const r = setStatus(state(), { team: "Blue", player: "twelve", status: "out" });
    expect(r.next?.checked.has("doug")).toBe(false);
    expect(r.next?.checked.has("nick2")).toBe(true);
  });

  test("says so when nothing changes", () => {
    const r = setStatus(state(), { team: "Blue", player: "twelve", status: "in" });
    expect(r.next).toBeNull();
    expect(r.reply).toEqual({ ok: true, say: "12 Morand is already in for Blue." });
  });

  test("an unknown name is an error", () => {
    const r = setStatus(state(), { team: null, player: "Zed Zebra", status: "out" });
    expect(r.next).toBeNull();
    expect("error" in r.reply).toBe(true);
  });
});

describe("setOwnStatus", () => {
  test("not linked to a player", () => {
    expect(setOwnStatus(state(), null, "out")).toEqual({
      next: null,
      reply: { ok: false, error: "You're not linked to a player, so I can't find you on the list." },
    });
  });

  test("linked, but on neither list", () => {
    expect(setOwnStatus(state(), "stranger", "out")).toEqual({
      next: null,
      reply: { ok: false, error: "You're not on either team's list for this game." },
    });
  });

  test("unticks your own row", () => {
    const r = setOwnStatus(state(), "doug", "out");
    expect(r.next?.checked.has("doug")).toBe(false);
    expect(r.reply).toEqual({ ok: true, say: "You're out for Blue." });
  });
});

describe("addSub", () => {
  test("asks for the team, then the position", () => {
    const noTeam = addSub(state(), { team: null, player: "Jordan Lee", position: "forward" });
    expect(noTeam.next).toBeNull();
    expect("ask" in noTeam.reply && noTeam.reply.ask).toBe("Which team is the sub for, Blue or Yellow?");
    const noPos = addSub(state(), { team: "Blue", player: "Jordan Lee", position: null });
    expect("ask" in noPos.reply && noPos.reply.ask).toBe("Is Jordan Lee playing forward, defense, or goalie?");
  });

  test("adds a league player as a ticked sub", () => {
    const r = addSub(state(), { team: "Blue", player: "jordan lee", position: "forward" });
    expect(r.next?.home.players.at(-1)).toEqual({ id: "jordan", name: "Jordan Lee", number: null, position: "forward", isSub: true });
    expect(r.next?.checked.has("jordan")).toBe(true);
    expect(r.reply).toEqual({ ok: true, say: "Jordan Lee in for Blue at forward." });
  });

  test("accepts spoken position words", () => {
    const r = addSub(state(), { team: "Yellow", player: "Chris Hall", position: "D" });
    expect(r.next?.away.players.at(-1)?.position).toBe("defense");
  });

  test("a name not in the league goes to the screen", () => {
    const r = addSub(state(), { team: "Blue", player: "Pat Newman", position: "forward" });
    expect(r).toEqual({
      next: null,
      reply: { ok: false, error: "Pat Newman isn't in the league yet. Add them on screen with New sub." },
    });
  });

  test("someone already on a list", () => {
    const r = addSub(state(), { team: "Yellow", player: "Doug Morand", position: "forward" });
    expect(r.next).toBeNull();
    expect("error" in r.reply && r.reply.error).toContain("already on the list");
  });
});

describe("summary", () => {
  test("counts, goalies, who's missing, and the Start prompt", () => {
    const s = summary(state());
    expect(s).toContain("Blue has 3 in, 1 goalie.");
    expect(s).toContain("Yellow has 3 in, 1 goalie.");
    expect(s).toContain("Not checked in for Blue: 22 Pace.");
    expect(s.endsWith("Tap Start game when you're ready.")).toBe(true);
  });

  test("warns about a missing goalie", () => {
    const s = summary(state({ checked: new Set(["doug", "garvin", "nick2", "joon"]) }));
    expect(s).toContain("Blue has no goalie checked in.");
  });
});

describe("setStatus ambiguity across teams", () => {
  test("asks when one team has a match and the other has several close ones", () => {
    const s = state();
    const garvins: CheckInState = {
      ...s,
      home: { ...s.home, players: [...s.home.players] },
      away: {
        ...s.away,
        players: [
          ...s.away.players,
          { id: "ross", name: "Ross Garvin", number: 5, position: "forward", isSub: false },
          { id: "ray", name: "Ray Garvin", number: 6, position: "forward", isSub: false },
        ],
      },
    };
    const r = setStatus(garvins, { team: null, player: "Garvin", status: "out" });
    expect(r.next).toBeNull();
    const ask = "ask" in r.reply ? r.reply.ask : "";
    expect(ask).toContain("9 Garvin");
    expect(ask).toContain("5 Garvin");
  });
});
