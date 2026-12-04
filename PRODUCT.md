# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Players and fans** of an adult recreational ice hockey league, the "Mostly Over The Hill" crowd. They check scores, standings, schedules and stats on their phones at the rink, on the bench, between shifts or at home afterwards. Signed-in players also check themselves in or out for the next game, post in the Locker Room and ask the Milkman voice assistant.
- **Scorekeepers**, who are volunteers. They run the pre-game roster check-in and score the game live from a phone at the rink: clock, goals, penalties, penalty shots, OT and shootout. Some use the push-to-talk voice scorekeeper.
- **Admins**, who run seasons, teams, players, playoffs, content pages and site settings.

## Product Purpose

M.O.T.H Hockey is the league's home on the web. Anyone can see public scores, standings, stats, schedules, game pages and season recaps without an account. The people who run the league get live scoring and admin tools behind a login. It succeeds when a game scored at the rink appears correctly and right away for everyone, and players can find their next game and their stats in a few taps.

Today it serves one league. Hosting other leagues is a later possibility, so new work should not hard-code anything that would prevent it. Multi-league support is not built and is not a current requirement.

## Positioning

M.O.T.H Hockey is built by and for its own league rather than being a generic league-management SaaS. Stats are derived from the live game event log, not entered as totals. Scoring is designed for a volunteer standing at the rink with a phone, and works by touch or by voice. Every game gets AI-written previews and recaps, and the Milkman is a voice assistant that knows the league.

## Operating Context

- Phone first. Most use is on a phone at a cold, loud rink, in bright or dim light, often one-handed and in a hurry. The scoring screen can be installed as a home-screen app (PWA) and opened full-screen.
- Game day: players check in or out before the game, a scorekeeper confirms the roster, then scores live. Finalizing a game locks it.
- Seasons: regular season and playoffs, then a season recap with awards, highlights and a photo and video gallery.
- Voice: the push-to-talk scorekeeper agent and the Milkman both run on LiveKit and act through the app's own server actions.

## Capabilities and Constraints

- Roles: public visitors, players, scorekeepers and admins. Every write is gated on the server.
- Standings use a per-season point system (3-2-1 or 2-1-0) with fixed tiebreakers. Subs don't count toward league leaders.
- Scoring writes can be undone. Voice writes are read back, and voice lineup changes open the lineup sheet so the scorekeeper sees them.
- Stack: Next.js App Router with React Server Components on Supabase (Postgres, Auth), deployed on Vercel. Package manager is bun.
- Terminology: Locker Room (message board), the Milkman (voice assistant), check-in, lineup, sub, finalize.

## Brand Commitments

- Name: **M.O.T.H Hockey**, "Mostly Over The Hill". Logo and banners are in `public/` (`moth-logo.png`, `moth-banner-*`) and `docs/images/`.
- Voice is locker-room wit: plain and quick, with dry beer-league humor. Humor belongs in recaps, previews, the Milkman and light copy. It never goes in errors, confirmations or live scoring, which stay plain and exact.
- Each team's accent color identifies that team everywhere it appears.

## Evidence on Hand

- Real league data: seasons, teams, rosters, games, event logs, awards and season photo and video galleries.
- Product screenshots in `docs/images/`: home, home on mobile, box score, standings, stats, team, recap, recap on mobile, scorekeeper.
- AI-written game previews, recaps and season reports, generated from real game data.
- Absent: testimonials, user counts and usage metrics. Do not fabricate them.

## Product Principles

1. **The rink is the test.** If it doesn't work one-handed on a phone at the rink, it doesn't work.
2. **Scoring is sacred.** Live scoring stays fast, hard to mis-tap, visible and undoable. Speed and correctness come before features.
3. **Open by default.** Scores, standings, stats and recaps stay public with no login. Logins exist only to unlock writes.
4. **Show what changed.** Every change, whether made by tap, by voice or by the Milkman, is visible where it happened and can be undone.
5. **One league now, more later.** Build for this league's reality without closing the door on hosting others.

## Accessibility & Inclusion

- Readable and operable in harsh rink light and with cold or gloved hands: large touch targets, high contrast and no hover-only actions.
- Voice is an alternative to touch, never the only way to do something. Everything voice can do can also be done on screen.
