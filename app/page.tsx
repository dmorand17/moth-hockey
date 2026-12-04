import Image from "next/image";
import { DataTable } from "@/components/DataTable";
import Link from "next/link";
import { GameCard, GameList, GameRow, LiveScoreCard } from "@/components/GameRow";
import { NextGameCard } from "@/components/NextGameCard";
import { teamLiveGame } from "@/lib/game-status";
import { ScrollFade } from "@/components/ScrollFade";
import { TeamBadge } from "@/components/TeamBadge";
import { SectionHeader } from "@/components/SectionHeader";
import { EmptyState } from "@/components/EmptyState";
import {
  getChampionTeamId,
  getSavedScoringLeaders,
  getSelectedSeason,
  getStandings,
  getUpcomingGames,
  getRecentResults,
  getScoringLeaders,
  getLiveGames,
  getMyNextGame,
} from "@/lib/queries";
import { formatClock, formatPeriod } from "@/lib/format";
import { seasonQuery, seasonSlug } from "@/lib/seasons";
import { NoSeason } from "@/components/NoSeason";
import { getSessionIfRole } from "@/lib/auth";
import { HomeBoard } from "@/components/HomeBoard";

type SearchParams = Promise<{ before?: string; boardSeason?: string; season?: string }>;

export default async function Home({ searchParams }: { searchParams: SearchParams }) {
  const { before, boardSeason, season: seasonParam } = await searchParams;
  const season = await getSelectedSeason(seasonParam);
  if (!season) {
    return (
      <div className="space-y-8 md:space-y-12">
        <NoSeason isAdmin={!!(await getSessionIfRole(["admin"]))} />
        <HomeBoard before={before} boardSeason={boardSeason} />
      </div>
    );
  }

  // A past season (picked with ?season=) shows its final state: no upcoming
  // games, leaders from the saved season totals, and links that stay on it.
  const isPast = !season.is_current;
  const q = seasonQuery(season);
  const [standings, live, upcoming, recent, leaders, championId, myNext] = await Promise.all([
    getStandings(season.id),
    isPast ? Promise.resolve([]) : getLiveGames(season.id),
    isPast ? Promise.resolve([]) : getUpcomingGames(season.id, 3),
    getRecentResults(season.id, 3),
    isPast ? getSavedScoringLeaders(season.id) : getScoringLeaders(season.id),
    season.finalized_at ? getChampionTeamId(season.id) : Promise.resolve(null),
    isPast ? Promise.resolve(null) : getMyNextGame(season.id),
  ]);
  const champion = standings.find((r) => r.team_id === championId);

  const totalGames = standings.reduce((s, r) => s + r.gp, 0) / 2;
  const top = (key: "points" | "goals" | "assists") =>
    [...leaders].sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name))[0] ?? null;
  const liveDetail = (g: (typeof live)[number]) => `${formatPeriod(g.period)} · ${formatClock(g.clock_seconds)}`;
  const myLive = myNext ? teamLiveGame(live, myNext.team.slug) : null;
  // Phones: the player's own live game is already in their card above.
  const otherLive = live.filter((g) => g.id !== myLive?.id);
  // Phones: live games get their own full-width cards above the strip, so the
  // strip runs next games (soonest first), then latest results (newest first).
  const strip = [...upcoming, ...recent.map((g) => ({ ...g, status: "final" as const }))];
  const leaderRows = [
    { label: "Points", unit: "PTS", key: "points" as const },
    { label: "Goals", unit: "G", key: "goals" as const },
    { label: "Assists", unit: "A", key: "assists" as const },
  ].map((l) => ({ ...l, player: top(l.key) }));

  return (
    <div className="space-y-8 md:space-y-10">
      {/* HERO: phones get a compact season lockup; the banner shows from md up. */}
      <section className="rise flex flex-col md:flex-row md:items-center gap-1 md:gap-8">
        <Image
          src="/moth-banner-strip.webp"
          alt="M.O.T.H Hockey League — Mostly Over the Hill"
          width={1200}
          height={432}
          fetchPriority="high"
          sizes="(min-width: 1024px) 560px, 460px"
          className="hidden md:block h-auto rounded-lg border border-rule md:w-[460px] lg:w-[560px] md:shrink-0"
        />
        <div className="min-w-0">
          <p className="eyebrow hidden md:block">Mostly Over The Hill Hockey League</p>
          <h1 className="font-display text-[40px] leading-[44px] md:text-[56px] md:leading-[64px] tracking-[0.02em]">
            <span className="sr-only">M.O.T.H Hockey — </span>
            {season.name}
          </h1>
          <p className="text-[14px] leading-5 text-ink-faint tnum">
            {!isPast && "Season in progress · "}
            {totalGames} {totalGames === 1 ? "game" : "games"} played
          </p>
        </div>
      </section>

      {/* Linked players: their own next game and check-in, before anything else. */}
      {myNext && (
        <div className="rise md:max-w-xl">
          <NextGameCard next={myNext} live={myLive && { ...myLive, detail: liveDetail(myLive) }} />
        </div>
      )}

      {/* Season finished: point everyone at the recap. */}
      {(season.finalized_at || isPast) && (
        <Link
          href={`/seasons/${seasonSlug(season.name)}/recap`}
          className="rise panel flex items-center gap-3 p-4 md:p-5 hover:bg-board-hover hover:border-rule-strong transition-colors"
        >
          <span className="min-w-0 flex-1">
            <span className="eyebrow block text-gold!">🏆 Season recap</span>
            <span className="mt-0.5 block text-[16px] font-semibold text-ink">
              {champion ? `${champion.name} are the ${season.name} champions` : `${season.name} is in the books`}
            </span>
            <span className="block text-[14px] text-ink-faint">Awards, final standings, leaders and playoff highlights</span>
          </span>
          <span aria-hidden className="text-[20px] text-ink-faint">→</span>
        </Link>
      )}

      {/* PHONES: live games full width, then the scores strip (next, then latest results). */}
      {(otherLive.length > 0 || strip.length > 0) && (
        <section className="md:hidden rise delay-1 space-y-3">
          <SectionHeader eyebrow={otherLive.length > 0 ? "Live now" : "Next & latest"} title="Scores" linkHref={`/schedule${q}`} linkLabel="Schedule" />
          {otherLive.map((g) => (
            <LiveScoreCard
              key={g.id}
              id={g.id}
              home_team={g.home_team}
              away_team={g.away_team}
              home_score={g.home_score}
              away_score={g.away_score}
              liveDetail={liveDetail(g)}
            />
          ))}
          {strip.length > 0 && (
            <ScrollFade className="-mx-4 scroll-px-4">
              <ul className="flex gap-3 px-4 pb-1 w-max">
                {strip.map((g) => (
                  <li key={g.id}>
                    <GameCard
                      id={g.id}
                      scheduled_at={g.scheduled_at}
                      status={g.status}
                      home_team={g.home_team}
                      away_team={g.away_team}
                      home_score={"home_score" in g ? g.home_score : undefined}
                      away_score={"away_score" in g ? g.away_score : undefined}
                      decided_in={"decided_in" in g ? g.decided_in : undefined}
                      kind={g.kind}
                      playoff_round={g.playoff_round}
                    />
                  </li>
                ))}
              </ul>
            </ScrollFade>
          )}
        </section>
      )}

      <div className="grid gap-8 lg:gap-10 min-[900px]:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_320px] items-start">
        {/* MAIN COLUMN */}
        <div className="space-y-8 md:space-y-10 min-w-0">
          <section className="rise delay-1">
            <SectionHeader eyebrow="League table" title="Standings" linkHref={`/standings${q}`} linkLabel="Full standings" />
            {isPast && totalGames === 0 ? (
              <EmptyState
                compact
                title={`Game-by-game records aren't on file for ${season.name}.`}
                linkHref={`/standings${q}`}
                linkLabel="Final standings"
              />
            ) : (
              <DataTable caption={`${season.name} standings`}>
                  <thead>
                    <tr>
                      <th scope="col" className="text-left w-10 pl-4">#</th>
                      <th scope="col" className="text-left">Team</th>
                      <th scope="col" className="text-right sm:w-14">GP</th>
                      <th scope="col" className="text-right sm:w-14 sm:hidden">W-L-OTL</th>
                      <th scope="col" className="text-right sm:w-14 hidden sm:table-cell">W</th>
                      <th scope="col" className="text-right sm:w-14 hidden sm:table-cell">L</th>
                      <th scope="col" className="text-right sm:w-14 hidden sm:table-cell">OTL</th>
                      <th scope="col" className="text-right sm:w-14 hidden sm:table-cell">GF</th>
                      <th scope="col" className="text-right sm:w-14 hidden sm:table-cell">GA</th>
                      <th scope="col" className="text-right sm:w-14 pr-4">PTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((row, i) => (
                      <tr key={row.team_id}>
                        <td className={`pl-4 ${i === 0 ? "text-gold font-bold" : "text-ink-faint"}`}>
                          {i + 1}
                          {i === 0 && <span className="sr-only"> (first place)</span>}
                        </td>
                        <td className="max-w-0 w-full">
                          <TeamBadge name={row.name} slug={row.slug} color={row.color} className="max-w-full" wrap seasonId={isPast ? season.id : undefined} />
                        </td>
                        <td className="text-right text-ink-dim">{row.gp}</td>
                        <td className="text-right text-ink-dim whitespace-nowrap sm:hidden">
                          {row.w}-{row.l}-{row.otl}
                        </td>
                        <td className="text-right text-ink-dim hidden sm:table-cell">{row.w}</td>
                        <td className="text-right text-ink-dim hidden sm:table-cell">{row.l}</td>
                        <td className="text-right text-ink-dim hidden sm:table-cell">{row.otl}</td>
                        <td className="text-right text-ink-dim hidden sm:table-cell">{row.gf}</td>
                        <td className="text-right text-ink-dim hidden sm:table-cell">{row.ga}</td>
                        <td className="text-right pr-4 font-bold text-ink">{row.pts}</td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
            )}
          </section>

          {!isPast && (
            <section className="hidden md:block">
              <SectionHeader eyebrow={live.length > 0 ? "Live & next" : "Next up"} title="Upcoming" />
              {live.length + upcoming.length === 0 ? (
                <EmptyState compact title="No upcoming games." linkHref="/schedule" linkLabel="Full schedule" />
              ) : (
                <GameList>
                  {live.map((g) => (
                    <GameRow
                      key={g.id}
                      id={g.id}
                      scheduled_at={g.scheduled_at}
                      status="live"
                      home_team={g.home_team}
                      away_team={g.away_team}
                      home_score={g.home_score}
                      away_score={g.away_score}
                      kind={g.kind}
                      playoff_round={g.playoff_round}
                      showDate
                    />
                  ))}
                  {upcoming.map((g) => (
                    <GameRow
                      key={g.id}
                      id={g.id}
                      scheduled_at={g.scheduled_at}
                      status={g.status}
                      home_team={g.home_team}
                      away_team={g.away_team}
                      kind={g.kind}
                      playoff_round={g.playoff_round}
                      showDate
                    />
                  ))}
                </GameList>
              )}
            </section>
          )}

          <section className="hidden md:block">
            <SectionHeader eyebrow="Latest" title="Recent results" linkHref={`/schedule${q}`} linkLabel="Schedule" />
            {recent.length === 0 ? (
              <EmptyState compact title="No results yet — first puck drops soon." />
            ) : (
              <GameList>
                {recent.map((g) => (
                  <GameRow
                    key={g.id}
                    id={g.id}
                    scheduled_at={g.scheduled_at}
                    status="final"
                    home_team={g.home_team}
                    away_team={g.away_team}
                    home_score={g.home_score}
                    away_score={g.away_score}
                    decided_in={g.decided_in}
                    kind={g.kind}
                    playoff_round={g.playoff_round}
                    showDate
                  />
                ))}
              </GameList>
            )}
          </section>
        </div>

        {/* SIDEBAR */}
        <aside className="space-y-8 md:space-y-10 min-w-0 min-[900px]:sticky min-[900px]:top-[calc(var(--header-h)+24px)]" aria-label="League leaders">
          <section className="rise delay-2">
            <SectionHeader
              eyebrow={isPast ? season.name : `${season.name} · Regular season`}
              title="League leaders"
              linkHref={`/stats${q}`}
              linkLabel="All stats"
            />
            {/* Phones/tablets: one 3-up row (a player who leads several categories
                reads once per tile). In the desktop side column: a list of rows. */}
            <ul className="grid grid-cols-3 gap-2 min-[900px]:grid-cols-1">
              {leaderRows.map(({ label, unit, key, player }) => (
                <li key={label}>
                  {player ? (
                    <Link
                      href={`/players/${player.player_id}`}
                      className="panel h-full p-3 flex flex-col gap-1 min-[900px]:grid min-[900px]:grid-cols-[1fr_auto] min-[900px]:gap-x-3 min-[900px]:gap-y-0.5 hover:bg-board-hover hover:border-rule-strong transition-colors"
                    >
                      <span className="eyebrow">{label}</span>
                      <span className="flex items-baseline gap-1 min-[900px]:col-start-2 min-[900px]:row-start-1 min-[900px]:row-span-3 min-[900px]:self-center">
                        <span className="digit text-[26px] leading-none text-gold">{player[key]}</span>
                        <span className="text-[12px] font-semibold text-ink-faint">{unit}</span>
                      </span>
                      <span className="text-[14px] font-semibold leading-5 text-ink line-clamp-2">{player.name}</span>
                      {player.team && (
                        <span className="flex items-start gap-1.5 text-[12px] leading-4 text-ink-faint min-w-0">
                          <span aria-hidden className="swatch w-1 h-4 shrink-0 rounded-[1px]" style={{ background: player.team.color }} />
                          <span>{player.team.name}</span>
                        </span>
                      )}
                    </Link>
                  ) : (
                    <div className="panel h-full p-3">
                      <span className="eyebrow">{label}</span>
                      <p className="mt-1 text-[13px] text-ink-faint">No leader yet</p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

        </aside>
      </div>

      {/* MESSAGE BOARD — full width so posts have room to breathe */}
      <HomeBoard before={before} boardSeason={boardSeason} />
    </div>
  );
}
