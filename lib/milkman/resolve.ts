// Fuzzy name resolution for the Milkman. Speech-to-text mangles names, so
// callers pass whatever the agent heard ("the giants", "jon smyth") and we
// match it against the real rows in code instead of trusting the LLM.

export type Named = { id: string; names: string[] };

export type Resolution<T extends Named> =
  | { status: "match"; item: T }
  | { status: "ambiguous"; items: T[] }
  | { status: "none" };

export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const FILLER = new Set(["the", "team", "of", "a", "an", "for", "player", "number"]);

function tokens(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((t) => t && !FILLER.has(t));
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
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

/** Rough phonetic key: catches "jon"/"john", "smyth"/"smith", "kris"/"chris". */
export function phoneticKey(word: string): string {
  const w = word
    .replace(/^(kn|gn|pn|wr)/, "n")
    .replace(/^x/, "z")
    .replace(/ph/g, "f")
    .replace(/ck|c(?=[aou])|q/g, "k")
    .replace(/ch/g, "k")
    .replace(/(?<!^)h/g, "")
    .replace(/[wy]/g, "i")
    .replace(/(.)\1+/g, "$1");
  const first = w[0] ?? "";
  return first + w.slice(1).replace(/[aeiou]/g, "");
}

/** 0..1 similarity of one spoken word to one real word. */
export function wordScore(q: string, c: string): number {
  if (q === c) return 1;
  if (q.length >= 3 && c.startsWith(q)) return 0.9;
  if (c.length >= 3 && q.startsWith(c)) return 0.8;
  // "giant" vs "giants"
  const edit = 1 - levenshtein(q, c) / Math.max(q.length, c.length);
  const phon = phoneticKey(q) === phoneticKey(c) && q.length >= 3 ? 0.85 : 0;
  return Math.max(edit >= 0.65 ? edit : 0, phon);
}

/** Score a query against one candidate name; 0 when any query word has no home. */
export function nameScore(query: string, name: string): number {
  const q = tokens(query);
  const c = tokens(name);
  if (q.length === 0 || c.length === 0) return 0;
  if (normalize(query) === normalize(name)) return 1;
  let total = 0;
  const used = new Set<number>();
  for (const qt of q) {
    let best = 0;
    let bestIdx = -1;
    c.forEach((ct, i) => {
      if (used.has(i)) return;
      const s = wordScore(qt, ct);
      if (s > best) {
        best = s;
        bestIdx = i;
      }
    });
    if (best < 0.6) return 0;
    used.add(bestIdx);
    total += best;
  }
  // Words of the real name the user didn't say cost a little ("Smith" vs "John Smith").
  const coverage = q.length / c.length;
  return (total / q.length) * (0.85 + 0.15 * Math.min(1, coverage));
}

const AMBIGUOUS_GAP = 0.06;
const MIN_SCORE = 0.6;

export function resolveName<T extends Named>(query: string, items: T[]): Resolution<T> {
  const scored = items
    .map((item) => ({ item, score: Math.max(0, ...item.names.map((n) => nameScore(query, n))) }))
    .filter((s) => s.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { status: "none" };
  const best = scored[0];
  const close = scored.filter((s) => best.score - s.score <= AMBIGUOUS_GAP);
  if (close.length === 1) return { status: "match", item: best.item };
  return { status: "ambiguous", items: close.slice(0, 4).map((s) => s.item) };
}

export type TeamLite = { id: string; name: string; slug: string };
export type PlayerLite = { id: string; first_name: string; last_name: string };

export const teamNamed = (t: TeamLite): TeamLite & Named => ({ ...t, names: [t.name, t.slug.replace(/-/g, " ")] });
export const playerNamed = (p: PlayerLite): PlayerLite & Named => ({
  ...p,
  names: [`${p.first_name} ${p.last_name}`, p.last_name, p.first_name],
});

export const resolveTeam = (query: string, teams: TeamLite[]) => resolveName(query, teams.map(teamNamed));
export const resolvePlayer = (query: string, players: PlayerLite[]) =>
  resolveName(query, players.map(playerNamed));
