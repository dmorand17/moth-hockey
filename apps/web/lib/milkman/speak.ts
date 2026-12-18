// Speakable dates and times. Everything is in the league timezone
// (America/New_York), never the server's, so "8:20 PM" is the rink's 8:20 PM.
import { LEAGUE_TIME_ZONE, leagueDateKey } from "@/lib/timezone";

const dayNumber = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

export function speakTime(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString("en-US", { timeZone: LEAGUE_TIME_ZONE, hour: "numeric", minute: "2-digit" })
    .replace(":00", "");
}

/** "today at 8:20 PM", "tomorrow at 7 PM", "Thursday at 9:40 PM", "Thursday, December 10 at 8 PM". */
export function speakWhen(iso: string, now: Date = new Date()): string {
  const diff = dayNumber(leagueDateKey(iso)) - dayNumber(leagueDateKey(now.toISOString()));
  const time = speakTime(iso);
  const at = new Date(iso);
  const weekday = at.toLocaleDateString("en-US", { timeZone: LEAGUE_TIME_ZONE, weekday: "long" });
  if (diff === 0) return `today at ${time}`;
  if (diff === 1) return `tomorrow at ${time}`;
  if (diff === -1) return `yesterday at ${time}`;
  if (diff > 1 && diff < 7) return `${weekday} at ${time}`;
  const date = at.toLocaleDateString("en-US", { timeZone: LEAGUE_TIME_ZONE, month: "long", day: "numeric" });
  return `${weekday}, ${date} at ${time}`;
}

/** "Thursday, December 10" in the league timezone (no time of day). */
export function speakDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: LEAGUE_TIME_ZONE,
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "A, B, and C". */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}
