# Architecture

How M.O.T.H Hockey is built today: the stack, where code lives, how pages read and write data, and how auth works. Read it before you add a route, an action, or a Supabase call. For *why* things are this way (scope, decisions, league rules), see [`initial-build/PLAN.md`](./initial-build/PLAN.md).

## Stack

| Piece | Notes |
| --- | --- |
| Next.js 16 (App Router) + React 19 | Server-first rendering. APIs differ from older versions. |
| Tailwind v4 | Configured in `app/globals.css`. There is no `tailwind.config.*`. |
| Supabase | Postgres and Auth. |
| Vercel | Hosting, cron (`vercel.json`), and Blob storage for recap media. |
| bun | Package manager and runtime (`bun.lock`). |
| TypeScript | The `@/*` path alias points at `apps/web/` (`apps/web/tsconfig.json`). |
| LiveKit Agents (Python, uv) | The two voice agents in `apps/agents/scorekeeper/` and `apps/agents/milkman/`. They deploy to LiveKit Cloud, not Vercel. |

## Where code lives

```
apps/
  web/                      the Next.js app; Vercel builds from here (Root Directory: apps/web)
    package.json, bun.lock, next.config.ts, tsconfig.json, eslint.config.mjs, …
    app/                    App Router routes (see Routes below)
      layout.tsx            root layout: fonts, role-aware header nav, footer
      globals.css           Tailwind v4 entry point and design tokens
      <route>/page.tsx      a route (Server Component by default)
      <route>/actions.ts    server actions ("use server") for that route's writes
      auth/confirm/         magic-link landing page; POSTs to verify the token
      auth/callback/        fallback: exchanges a magic-link code for a session
      api/                  route handlers (see Route handlers below)
      admin/players/export/ admin-only CSV download of the players list
      seasons/[slug]/recap/ recap page, summary-actions.ts (AI report), media-actions.ts (gallery)
      post-actions.ts       message board writes
      season-actions.ts     header season picker
      milkman-actions.ts    read-only helpers the Milkman's browser bridge calls
    components/             shared components (mostly client and presentational)
      recap/                season recap sections: summary admin, jump bar, gallery, lightbox, uploader
    lib/
      queries.ts            server-side read helpers (typed Supabase selects)
      auth.ts               session and role gating
      supabase/             Supabase client factories and generated types
      scoring/              live-game writes (goal, penalty, period, clock, undo) shared by the
                            scorekeeper actions and the MCP server; pure validators
      voice/                voice scorekeeper: command mapping, roster name/number resolution,
                            RPC contract, voice log checks
      mcp/                  MCP tool definitions, bearer auth, service-role backend
      milkman/              Milkman voice assistant: tools, fuzzy name resolution, stats, spoken
                            times, rate limit, model settings, tab RPC handlers, pre-game check-in
                            (checkin.ts + checkin-registry.ts, the bridge the open check-in screen registers)
      write-ups/            AI game write-ups: OpenRouter client, prompt, parse, data, generate
      recap-summary/        AI season report: facts, prompt, output checks, admin controls
      usage/                AI and LiveKit cost tracker: price math, ingest auth and validation,
                            agent reporter, stats (see COSTS.md)
      box-score.ts          box score stat lines from the lineup and events
      lineup-availability.ts writes the scorekeeper's check-in back to game_availability
      matchup.ts            matchup stats (game preview and write-ups)
      leaders.ts            scoring leaders
      standings.ts          standings and tiebreakers
      board.ts              message board helpers
      awards.ts             award labels, display order, badge styles
      seasons.ts            season identity and lifecycle (recap target, slugs)
      season-schedule.ts    round-robin schedule generation
      season-finalize.ts    season totals, champion, proposed award winners
      season-recap.ts       recap computations (moments, leaders, jump links)
      media.ts              recap media rules: paths, types and limits, URL checks, reorder
      storage.ts            the only server code that talks to Vercel Blob
      players-export.ts     admin player filters and formula-safe CSV columns
      install.ts            platform and browser detection for the Get the app guide
      format.ts, timezone.ts, paginate.ts, …  small pure helpers
      *.test.ts             `bun test` specs for the pure modules
    proxy.ts                Next 16 middleware: refreshes the auth cookie on each request
    public/                 icons, banners, manifest.webmanifest, sw.js (service worker) and
                            offline.html
    vercel.json             Vercel cron (daily /api/cron/write-ups)
    scripts/                dev-lan.sh, local/ (sample seed; imports lib/)
  agents/
    scorekeeper/            voice scorekeeper agent (Python/uv project with its own Dockerfile)
    milkman/                Milkman voice agent (Python/uv project with its own Dockerfile)
scripts/                supabase-push.sh, reset-staging.sh (cloud database operations)
supabase/               migrations/, seed.sql, config.toml (local stack), templates/ (auth
                        emails), reset-staging.sql, seed-spring-2025.sql
docs/                   this folder
justfile                common commands for every app (run `just`)
```

Paths elsewhere in these docs (`app/…`, `lib/…`, `components/…`) are relative to `apps/web/`. The voice agents and the web app share contracts by name only: tests on each side read the other's source to keep tool names and patterns in step.

## How pages read and write data

- **Reads.** Pages are React Server Components. They call typed helpers in `lib/queries.ts`, which use the server Supabase client. Stats and standings are computed at query time from `game_events`, not stored, until a season is finalized. See [`DATABASE.md`](./DATABASE.md).
- **Writes.** Each route keeps its writes in a colocated `actions.ts` (`"use server"`), such as `app/score/[gameId]/actions.ts` or `app/admin/seasons/actions.ts`. An action calls `requireRole(...)` first, then writes with the server client. Row-level security (RLS) in Postgres is the second check.
- **Interactive UI** lives in client components (`"use client"`), such as `components/LiveScoring.tsx`, `components/RosterCheckIn.tsx`, `components/StatsExplorer.tsx` and `app/admin/seasons/color-swatches.tsx`.
- **Season recap AI report.** An admin action builds a facts JSON from the page's own data (`lib/recap-summary/facts.ts`), calls OpenRouter, and saves a draft to `season_recap_drafts`. Publishing copies it to `season_recaps`, which the public can read. The rest of the recap page is computed on every request.
- **Recap media.** The browser uploads straight to Vercel Blob with `upload()` from `@vercel/blob/client`. It gets a token from `/api/media/upload`, which only admins can get, and only for `seasons/{slug}/` (`dev/seasons/{slug}/` outside production). The browser then calls `recordSeasonMedia`, which checks the URL and the blob's real type and size before it inserts the `season_media` row.

## Home-screen app (PWA)

The site installs to a phone's home screen and opens full screen. `public/manifest.webmanifest` describes the app, and `app/layout.tsx` adds the iOS `appleWebApp` tags.

- **Service worker.** `components/PwaSetup.tsx` registers `public/sw.js` in production builds only. It caches nothing the app shows, so scores are never stale: its fetch handler only catches page loads that fail with no connection and serves `public/offline.html`. It exists because Chrome on Android shows its install prompt only to sites with a service worker. `next.config.ts` serves `sw.js` with `no-store`, and `proxy.ts` skips it.
- **Install prompt.** `PwaSetup.tsx` also catches Chrome's `beforeinstallprompt` on the first page load and keeps it, so the Install button on `/about/app` (`components/InstallGuide.tsx`) can show the prompt later. iOS has no prompt, so the guide shows the Share → Add to Home Screen steps instead.
- **Entry points.** About → Get the app, the phone More sheet (hidden inside the installed app) and the short link `/install`. The scoring screen also has its own iOS tip (`components/InstallHint.tsx`).
- **iOS sign-in.** An installed app on iOS (added from Safari or Chrome) keeps its own cookies, separate from the browser, and email sign-in links open in the browser. So inside the app, players sign in with the code from the email instead (see [Sign-in](#sign-in)).

## Supabase clients

Pick the client that matches where your code runs.

| File | Runs in | Use it for |
| --- | --- | --- |
| `lib/supabase/server.ts` | Server Components, route handlers, server actions | The normal server client, bound to the request's cookies. RLS applies as the signed-in user. |
| `lib/supabase/service.ts` | Server jobs with no user session | Service-role client (`SUPABASE_SECRET_KEY`). **Bypasses RLS.** Used by the write-up cron (`app/api/cron/write-ups/route.ts`, `lib/write-ups/generate.ts`), the cost tracker (`lib/usage/store.ts`) and the MCP server (`lib/mcp/backend.ts`). |
| `lib/supabase/client.ts` | Browser (`"use client"`) | Client components |
| `lib/supabase/middleware.ts` | `updateAuthSession()` | Refreshes the session token and rewrites auth cookies on each request |
| `proxy.ts` (repo root) | Next 16 middleware | Calls `updateAuthSession` for every non-static route |

Every client is typed with `lib/supabase/database.types.ts`, which is generated (see [`DEVELOPMENT.md`](./DEVELOPMENT.md#regenerate-the-db-types)).

Next 16 renamed `middleware.ts` to `proxy.ts`, which exports `proxy(...)`. `lib/supabase/middleware.ts` only holds the refresh logic.

## Auth and roles

### Sign-in

Sign-in is passwordless: an emailed link, or the code printed in the same email.

1. `/login` and `/signup` call `supabase.auth.signInWithOtp(...)`.
2. The emailed link goes to `/auth/confirm?token_hash=…`.
3. `app/auth/confirm/page.tsx` shows a button. It POSTs to `app/auth/confirm/actions.ts`, which calls `verifyOtp` and sets the session cookie.

Or, on the Check-your-email panel, the player types the code (`{{ .Token }}` in `supabase/templates/`, the same one-time token as the link). `components/SignInCodeForm.tsx` posts it to `verifySignInCode` in `app/login/actions.ts`, which calls `verifyOtp({ email, token, type: "email" })`. That type covers new signups and existing accounts. The code signs in whichever browser typed it, which is what the iPhone home-screen app needs. Inside the installed app, the panel leads with the code: it drops the "or", moves the code box up and says not to tap the link. These switches are CSS only, through the `standalone:` variant in `app/globals.css` (`@media (display-mode: standalone)`), so the page is right on first paint.

Verifying only on POST means email link scanners, which GET the link, can't use up the one-time token. `app/auth/callback/route.ts` (`exchangeCodeForSession`) remains as a fallback. It builds redirect URLs from the request's `host` header, so Next dev's `127.0.0.1` → `localhost` switch doesn't strand the cookie.

### Roles

Each user has exactly one role, stored in `user_roles`: `admin`, `scorekeeper`, `team_captain` or `player`. New signups get `player`. A move to multiple roles per user is designed in [`initial-build/MULTI-ROLE.md`](./initial-build/MULTI-ROLE.md) but not built.

Gate code with the helpers in `lib/auth.ts`:

| Helper | Returns | Use when |
| --- | --- | --- |
| `getAuthSession()` | `{ userId, email, role }` or `null` | You need the current user |
| `requireRole([...])` | The session. Redirects to `/login` if signed out, or to `/?error=forbidden` if the role is wrong. | The page or action is role-only |
| `getSessionIfRole([...])` | The session, or `null`. Never redirects. | The page is public but shows extra UI to some roles |
| `getBoardViewer()` | `null` if signed out, else the viewer with `isAdmin` and `isLinked` (linked to a roster player) | Message board: posting needs `isLinked`; admins can edit and delete |

RLS enforces the same rules in the database through helper functions: `is_admin()`, `is_scorekeeper_or_admin()` and `is_team_captain_or_admin()`. See [`DATABASE.md`](./DATABASE.md#helper-functions-rls).

## Routes

### Public pages

Anyone can read these: `/`, `/teams/[slug]`, `/players/[id]`, `/schedule`, `/games/[id]`, `/standings`, `/stats`, `/stats/all-time`, `/seasons/[slug]/recap` (plus its `opengraph-image` share card), `/about`, `/about/[section]` and `/about/app` (the Get the app install guide).

Redirects: `/teams` goes to `/standings` and `/install` goes to `/about/app` (`next.config.ts`). `/recap` goes to the latest season recap.

**Season selection.** Home, `/teams/[slug]`, `/standings`, `/schedule` and `/stats` show the season chosen by `selectedSeasonId()` in `lib/queries.ts`. It uses `?season=<id>` first, then the `season` cookie set by the header picker (`components/HeaderSeasonPicker.tsx` → `app/season-actions.ts`), then the current season.

**Contact info** on `/players/[id]` shows only to `admin` and `team_captain`, via `getSessionIfRole`.

**Message board.** The board is on the homepage (`components/HomeBoard.tsx`, section 01), with writes in `app/post-actions.ts`. It shows the current season, with earlier seasons as a read-only archive (`?boardSeason=`). It pages with `?before=` and still shows off-season. Games have their own discussion on the game page. Anyone can read. Posting needs a signed-in user linked to a roster player (`getBoardViewer()`, plus RLS).

### Auth pages

`/login`, `/signup`, `/account`, `/auth/confirm`, `/auth/callback`.

### Role-gated pages

Enforced by `requireRole` and RLS.

| Route | Role |
| --- | --- |
| `/admin` and `/admin/*`: seasons, `seasons/[id]/finalize`, rosters, players, schedule, users, content, costs, settings | `admin` |
| `/score`, `/score/[gameId]`, `/score/[gameId]/roster` | `admin` or `scorekeeper` |
| `/captains/contacts` | `admin` or `team_captain` |

`/admin/costs` is the AI and LiveKit cost tracker (see [`COSTS.md`](./COSTS.md)). `/admin/settings` holds site settings, starting with the Milkman's models.

### Route handlers

| Route | Who can call it | What it does |
| --- | --- | --- |
| `/admin/players/export` | Admin session, else 403 | CSV of the current season's players. Honors the screen's `q`, `team` and `link` filters and an allowlisted `columns` set; names only when `columns` is missing or invalid. |
| `/api/media/upload` | Admin session, else 403 | Issues Vercel Blob client-upload tokens |
| `/api/cron/write-ups` | `Authorization: Bearer $CRON_SECRET` | Daily AI write-ups (Vercel cron, `vercel.json`) |
| `/api/hooks/new-user` | `x-webhook-secret: $NEW_USER_WEBHOOK_SECRET` | Supabase database webhook; emails an admin about a new signup (see [`EMAIL.md`](./EMAIL.md)) |
| `/api/admin/usage/ingest` | `Authorization: Bearer $USAGE_INGEST_TOKEN` (at least 32 chars, constant-time compare) | Voice agents report usage here (see [`COSTS.md`](./COSTS.md)) |
| `/api/voice/token` | Admin or scorekeeper session, live game only. 404 unless `NEXT_PUBLIC_VOICE_SCOREKEEPER=1` and LiveKit env are set. | Mints a LiveKit token and dispatches the voice scorekeeper agent |
| `/api/mcp` | `Authorization: Bearer $MCP_API_TOKEN`. 404 unless `MCP_ENABLED=1`. | Scorekeeping MCP server. Uses the service-role client after the check; live games only. |
| `/api/milkman/token` | Signed-in session, else 401; per-user rate limit. 404 unless `NEXT_PUBLIC_MILKMAN=1` and LiveKit env are set. | Mints a LiveKit token and dispatches the `milkman` agent |
| `/api/milkman/tools/[tool]` | `Authorization: Bearer <tool pass>` signed by the token route, else 401 | Read-only queries for the Milkman agent |

The Milkman can also act in the user's open tab over LiveKit RPC. Only the agent participant can call it. Navigation uses an allowlist. Marking in or out and posting to the board run as the signed-in user, through `setAvailability` and `createPost`, after a spoken yes. See [`MILKMAN.md`](./MILKMAN.md).
