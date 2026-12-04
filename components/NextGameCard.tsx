import Link from "next/link";
import { StatusChip } from "@/components/Chips";
import { CheckInToggle } from "@/components/CheckInToggle";
import { TeamBadge } from "@/components/TeamBadge";
import { formatDate, formatTime } from "@/lib/format";
import type { MyNextGame } from "@/lib/queries";

type LiveSide = { name: string; slug: string; color: string } | null;
export type MyLiveGame = {
  id: string;
  home_team: LiveSide;
  away_team: LiveSide;
  home_score: number | null;
  away_score: number | null;
  detail: string;
};

// A linked player's next game with the In/Out check-in. Shown first on the
// home page and on /account. While their team is playing it shows that game.
export function NextGameCard({
  next,
  live = null,
  headingLevel = "h2",
}: {
  next: MyNextGame;
  live?: MyLiveGame | null;
  headingLevel?: "h2" | "h3";
}) {
  const { team, game } = next;
  const opponent = game ? (game.home_team?.id === team.id ? game.away_team : game.home_team) : null;
  const isHome = game?.home_team?.id === team.id;
  const H = headingLevel;
  return (
    <section className="panel p-4 space-y-3" aria-labelledby="next-game-heading">
      <div className="flex items-center justify-between gap-3">
        <H id="next-game-heading" className="font-display text-[26px] leading-[30px] tracking-[0.02em] text-ink">
          {live ? "You're on now" : "Your next game"}
        </H>
        {live ? (
          <Link
            href={`/games/${live.id}`}
            className="text-[14px] font-semibold text-ice hover:text-ink transition-colors inline-flex items-center min-h-11 shrink-0"
          >
            Follow live <span aria-hidden className="ml-1">→</span>
          </Link>
        ) : game && (
          <Link
            href={`/games/${game.id}`}
            className="text-[14px] font-semibold text-ice hover:text-ink transition-colors inline-flex items-center min-h-11 shrink-0"
          >
            Game <span aria-hidden className="ml-1">→</span>
          </Link>
        )}
      </div>
      {live ? (
        <div className="space-y-2">
          <StatusChip status="live" liveDetail={live.detail} />
          {[
            { side: live.away_team, score: live.away_score },
            { side: live.home_team, score: live.home_score },
          ].map(({ side, score }, i) => (
            <p key={i} className="flex items-center gap-3">
              <span aria-hidden className="swatch w-1 h-6 shrink-0 rounded-[1px]" style={{ background: side?.color ?? "var(--rule-strong)" }} />
              <span className="flex-1 min-w-0 truncate text-[18px] font-semibold text-ink">{side?.name ?? "TBD"}</span>
              <span className="digit text-[28px] leading-none text-ink">{score ?? 0}</span>
            </p>
          ))}
        </div>
      ) : game ? (
        <>
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
              <TeamBadge name={team.name} slug={team.slug} color={team.color} size="lg" asChild wrap />
              <span className="text-[15px] text-ink-faint">{isHome ? "vs" : "at"}</span>
              {opponent ? (
                <TeamBadge name={opponent.name} slug={opponent.slug} color={opponent.color} size="lg" asChild wrap />
              ) : (
                <span className="text-[18px]">TBD</span>
              )}
            </p>
            <p className="text-[14px] text-ink-dim tnum">
              {formatDate(game.scheduled_at)} · {formatTime(game.scheduled_at)}
              {game.location ? ` · ${game.location}` : ""}
            </p>
          </div>
          <CheckInToggle gameId={game.id} status={next.availability} />
        </>
      ) : (
        <p className="text-[14px] text-ink-faint">
          No upcoming {team.name} games on the schedule.
        </p>
      )}
    </section>
  );
}
