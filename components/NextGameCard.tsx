import Link from "next/link";
import { CheckInToggle } from "@/components/CheckInToggle";
import { TeamBadge } from "@/components/TeamBadge";
import { formatDate, formatTime } from "@/lib/format";
import type { MyNextGame } from "@/lib/queries";

// A linked player's next game with the In/Out check-in. Shown first on the
// home page and on /account.
export function NextGameCard({ next, headingLevel = "h2" }: { next: MyNextGame; headingLevel?: "h2" | "h3" }) {
  const { team, game } = next;
  const opponent = game ? (game.home_team?.id === team.id ? game.away_team : game.home_team) : null;
  const isHome = game?.home_team?.id === team.id;
  const H = headingLevel;
  return (
    <section className="panel p-4 space-y-3" aria-labelledby="next-game-heading">
      <div className="flex items-center justify-between gap-3">
        <H id="next-game-heading" className="font-display text-[26px] leading-[30px] tracking-[0.02em] text-ink">
          Your next game
        </H>
        {game && (
          <Link
            href={`/games/${game.id}`}
            className="text-[14px] font-semibold text-ice hover:text-ink transition-colors inline-flex items-center min-h-11 shrink-0"
          >
            Game <span aria-hidden className="ml-1">→</span>
          </Link>
        )}
      </div>
      {game ? (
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
          No games left on the {team.name} schedule. Rest the legs.
        </p>
      )}
    </section>
  );
}
