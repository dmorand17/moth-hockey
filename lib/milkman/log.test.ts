import { describe, expect, test } from "bun:test";
import { chatItems, mergeLog, rpcEntry, stepResult, toolEntries, transcriptEntry, type LogEntry } from "./log";

describe("toolEntries", () => {
  test("one entry per agent tool call, errors marked", () => {
    const json = JSON.stringify({
      calls: [
        { name: "show_page", args: '{"page":"stats"}', output: "Opened stats.", error: false },
        { name: "player_stats", args: "{}", output: "boom", error: true },
      ],
    });
    expect(toolEntries(json, "s1", 100)).toEqual([
      { id: "s1:0", at: 100, kind: "tool", text: 'show_page {"page":"stats"}', detail: "Opened stats.", error: false },
      { id: "s1:1", at: 100, kind: "tool", text: "player_stats {}", detail: "boom", error: true },
    ]);
  });

  test("a message that isn't the expected shape is ignored", () => {
    expect(toolEntries("not json", "s", 1)).toEqual([]);
    expect(toolEntries('{"calls":"x"}', "s", 1)).toEqual([]);
  });
});

test("rpcEntry shows the method, payload and reply", () => {
  expect(rpcEntry("r1", 5, "milkman.navigate", '{"page":"stats"}', { ok: true, say: "Opened stats." })).toEqual({
    id: "r1",
    at: 5,
    kind: "tab",
    text: 'milkman.navigate {"page":"stats"}',
    detail: '{"ok":true,"say":"Opened stats."}',
    error: false,
  });
  expect(rpcEntry("r2", 5, "milkman.navigate", "{}", { ok: false, error: "nope" }).error).toBe(true);
});

test("transcriptEntry tells the person from the Milkman", () => {
  const t = { text: "open stats", participantInfo: { identity: "fan-1" }, streamInfo: { id: "t1", timestamp: 9 } };
  expect(transcriptEntry(t, "fan-1")).toEqual({ id: "t1", at: 9, kind: "you", text: "open stats" });
  expect(transcriptEntry(t, "fan-2").kind).toBe("milkman");
});

test("mergeLog updates entries in place by id and keeps time order", () => {
  const a: LogEntry = { id: "t1", at: 9, kind: "you", text: "open" };
  const b: LogEntry = { id: "r1", at: 5, kind: "tab", text: "x" };
  const log = mergeLog(mergeLog([], [a, b]), [{ ...a, text: "open stats" }]);
  expect(log.map((e) => [e.id, e.text])).toEqual([
    ["r1", "x"],
    ["t1", "open stats"],
  ]);
});

test("interim and final transcripts of one segment are one entry", () => {
  const seg = { "lk.segment_id": "seg-1" };
  const interim = { text: "show the", participantInfo: { identity: "fan-1" }, streamInfo: { id: "s-a", timestamp: 9, attributes: seg } };
  const final = { text: "show the schedule", participantInfo: { identity: "fan-1" }, streamInfo: { id: "s-b", timestamp: 12, attributes: seg } };
  const log = mergeLog(mergeLog([], [transcriptEntry(interim, "fan-1")]), [transcriptEntry(final, "fan-1")]);
  expect(log).toEqual([{ id: "seg-1", at: 9, kind: "you", text: "show the schedule" }]);
});

describe("chatItems", () => {
  const say = (id: string, kind: LogEntry["kind"]): LogEntry => ({ id, at: 0, kind, text: id });
  test("folds each run of tool and tab lines into one group between messages", () => {
    const items = chatItems([say("u1", "you"), say("r1", "tab"), say("t1", "tool"), say("m1", "milkman"), say("t2", "tool")]);
    expect(items.map((i) => (i.kind === "steps" ? `steps:${i.steps.map((s) => s.id).join(",")}` : i.id))).toEqual([
      "u1",
      "steps:r1,t1",
      "m1",
      "steps:t2",
    ]);
    expect(items[1].id).toBe("r1");
  });
});

test("stepResult shows the words, not the tab's JSON reply", () => {
  expect(stepResult({ id: "a", at: 0, kind: "tab", text: "x", detail: '{"ok":true,"say":"Opened standings."}' })).toBe("Opened standings.");
  expect(stepResult({ id: "b", at: 0, kind: "tab", text: "x", detail: '{"ok":false,"error":"Open check-in first."}' })).toBe(
    "Open check-in first.",
  );
  expect(stepResult({ id: "c", at: 0, kind: "tool", text: "x", detail: "Opened standings." })).toBe("Opened standings.");
  expect(stepResult({ id: "d", at: 0, kind: "tool", text: "x" })).toBe("");
});
