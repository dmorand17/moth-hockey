// Spoken-reference resolution for the voice scorekeeper. Pure and DB-free so it
// can be unit tested: the agent passes what it heard ("twelve", "Garvin",
// "number 7 Smith"), and these helpers match it against the checked-in game
// roster. Ambiguity is returned to the caller, never guessed.

import { PENALTY_TYPES, type PenaltyType } from "@/app/score/[gameId]/penalty-types";

export type VoicePlayer = {
  id: string;
  name: string; // "First Last"
  number: number | null;
  position: "forward" | "defense" | "goalie";
};

export type VoiceTeam = { id: string; name: string };

export type Resolution<T> =
  | { kind: "match"; value: T }
  | { kind: "ambiguous"; candidates: T[] }
  | { kind: "none" };

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

// Filler words a speaker or STT adds around a player reference.
const FILLER = new Set(["number", "no", "num", "jersey", "the", "player", "guy", "kid", "on", "for", "from"]);

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/#/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Pull a jersey number out of a spoken reference: "12", "#12", "number twelve",
// "twenty two", "twenty-two". Returns the number and the remaining name words.
export function splitNumber(ref: string): { number: number | null; words: string[] } {
  const tokens = normalize(ref).split(" ").filter(Boolean);
  let number: number | null = null;
  const words: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d{1,3}$/.test(t)) {
      if (number === null) number = Number(t);
      continue;
    }
    if (t in NUMBER_WORDS) {
      let n = NUMBER_WORDS[t];
      const next = tokens[i + 1];
      if (n >= 20 && n % 10 === 0 && next && next in NUMBER_WORDS && NUMBER_WORDS[next] < 10) {
        n += NUMBER_WORDS[next];
        i++;
      }
      if (number === null) number = n;
      continue;
    }
    if (FILLER.has(t)) continue;
    words.push(t);
  }
  return { number, words };
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// 0..1 similarity between one spoken word and one name part.
function wordScore(spoken: string, part: string): number {
  if (spoken === part) return 1;
  if (part.length >= 3 && spoken.length >= 3 && (part.startsWith(spoken) || spoken.startsWith(part))) return 0.9;
  const d = levenshtein(spoken, part);
  const sim = 1 - d / Math.max(spoken.length, part.length);
  return sim >= 0.7 ? sim * 0.9 : 0;
}

// How well a set of spoken words matches a player's name. Every spoken word
// must hit some name part; the result is the mean of the best hits.
export function nameScore(words: string[], name: string): number {
  if (words.length === 0) return 0;
  const parts = normalize(name).split(" ").filter(Boolean);
  let total = 0;
  for (const w of words) {
    let best = 0;
    for (const p of parts) best = Math.max(best, wordScore(w, p));
    if (best === 0) return 0;
    total += best;
  }
  return total / words.length;
}

const MIN_SCORE = 0.7;
const CLEAR_GAP = 0.12;

export function resolvePlayer(ref: string, roster: VoicePlayer[]): Resolution<VoicePlayer> {
  const { number, words } = splitNumber(ref);
  let pool = roster;

  if (number !== null) {
    const byNumber = roster.filter((p) => p.number === number);
    if (byNumber.length === 1 && words.length === 0) return { kind: "match", value: byNumber[0] };
    if (byNumber.length > 0) pool = byNumber;
    else if (words.length === 0) return { kind: "none" };
  }
  if (words.length === 0) {
    return pool.length === 1 ? { kind: "match", value: pool[0] } : { kind: "ambiguous", candidates: pool };
  }

  const scored = pool
    .map((p) => ({ p, s: nameScore(words, p.name) }))
    .filter((x) => x.s >= MIN_SCORE)
    .sort((a, b) => b.s - a.s);

  if (scored.length === 0) {
    // A number that matched nobody's name: trust the name over a misheard number.
    if (pool !== roster) return resolvePlayer(words.join(" "), roster);
    return { kind: "none" };
  }
  if (scored.length === 1 || scored[0].s - scored[1].s >= CLEAR_GAP) {
    return { kind: "match", value: scored[0].p };
  }
  const top = scored[0].s;
  return { kind: "ambiguous", candidates: scored.filter((x) => top - x.s < CLEAR_GAP).map((x) => x.p) };
}

export function resolveTeam(
  ref: string,
  home: VoiceTeam,
  away: VoiceTeam,
): Resolution<VoiceTeam> {
  const words = normalize(ref).split(" ").filter((w) => w && w !== "team" && w !== "the");
  if (words.length === 0) return { kind: "none" };
  if (words.includes("home")) return { kind: "match", value: home };
  if (words.includes("away") || words.includes("visitor") || words.includes("visitors")) {
    return { kind: "match", value: away };
  }
  const h = nameScore(words, home.name);
  const a = nameScore(words, away.name);
  if (h >= MIN_SCORE && h > a) return { kind: "match", value: home };
  if (a >= MIN_SCORE && a > h) return { kind: "match", value: away };
  if (h >= MIN_SCORE && a === h) return { kind: "ambiguous", candidates: [home, away] };
  return { kind: "none" };
}

const PENALTY_SYNONYMS: Record<string, PenaltyType> = {
  trip: "tripping",
  tripped: "tripping",
  hook: "hooking",
  hooked: "hooking",
  slash: "slashing",
  slashed: "slashing",
  "high stick": "high_sticking",
  "high sticking": "high_sticking",
  "high sticks": "high_sticking",
  interference: "interference",
  interfere: "interference",
  hold: "holding",
  held: "holding",
  rough: "roughing",
  "cross check": "cross_checking",
  "cross checking": "cross_checking",
  "cross checked": "cross_checking",
  crosscheck: "cross_checking",
  crosschecking: "cross_checking",
};

// Map a spoken penalty to a PENALTY_TYPES value. Anything unrecognised is
// "other", and the caller keeps the spoken words as the description.
export function resolvePenaltyType(ref: string): { type: PenaltyType; other: string | null } {
  const n = normalize(ref).replace(/_/g, " ");
  const key = n.replace(/_/g, " ");
  for (const t of PENALTY_TYPES) {
    if (t !== "other" && key === t.replace(/_/g, " ")) return { type: t, other: null };
  }
  // Longest synonym first, so "high stick" wins over a bare "stick".
  const syns = Object.keys(PENALTY_SYNONYMS).sort((a, b) => b.length - a.length);
  for (const s of syns) {
    if (key === s || key.includes(s)) return { type: PENALTY_SYNONYMS[s], other: null };
  }
  for (const t of PENALTY_TYPES) {
    if (t !== "other" && key.includes(t.replace(/_/g, " ").slice(0, 5))) return { type: t, other: null };
  }
  const trimmed = ref.trim();
  return { type: "other", other: trimmed || null };
}

export function lastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
}

// Short spoken label: "twelve Smith" when a number is known, else the full name.
export function spokenPlayer(p: VoicePlayer): string {
  return p.number !== null ? `${p.number} ${lastName(p.name)}` : p.name;
}
