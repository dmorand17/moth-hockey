# Database

The Postgres schema as the migrations in `supabase/migrations/` (`0001`–`0036`) build it: tables, enums, row-level security, helper functions and triggers. Read it before you write a query, a server action, or a migration. The reasoning behind the model is in [`initial-build/PLAN.md`](./initial-build/PLAN.md).

To add a migration, follow [`DEVELOPMENT.md`](./DEVELOPMENT.md#add-a-migration), then add its row below.

## Key ideas

- **Anyone can read league data. Writes need a role.** Row-level security (RLS) is Postgres checking each row against the user's role. Admins can write everything; other roles get narrow rights listed in [Row-level security](#row-level-security).
- **Stats are derived, not stored, for the current season.** Goals, assists and standings come from `game_events` at query time. **Finalize season** saves the totals into `season_player_stats`; past seasons read that table.
- **Players are league-wide; teams are per season.** Teams are named by color (Red, Blue, White, Black) and the colors recur, but each season has its own `teams` rows and rosters. Players are redrafted every season, so the same player can be on different color teams in different seasons.
- **Each user has one role** (`user_roles`). New signups are `player`.

## Migrations

| File | What it does |
| --- | --- |
| `0001_initial_schema.sql` | Enums, all core tables, RLS, helper functions, `updated_at` triggers |
| `0002_add_game_kind.sql` | `game_kind` enum and `games.kind` (regular or playoff) |
| `0003_user_role_enum.sql` | Renames role `scorer` to `scorekeeper`; adds `team_captain` and `player` |
| `0004_auth_roles.sql` | `players.user_id`, `user_profiles`, new role helpers, signup trigger |
| `0005_team_captains.sql` | `team_captains` and the role-sync triggers |
| `0006_seasons_period_length.sql` | `seasons.period_length_minutes` (default 17) |
| `0007_games_playoffs.sql` | `playoff_round` enum and `games.playoff_round`; nullable team ids for playoff placeholders; one game per round per season |
| `0008_seasons_end_date_optional.sql` | Makes `seasons.end_date` nullable |
| `0009_game_availability.sql` | `availability_status` enum and `game_availability` (player in or out per game) |
| `0010_roster_captain.sql` | `team_players.is_captain`; `reconcile_team_captain()` and triggers that derive `team_captains` from it |
| `0011_team_players_unique_season.sql` | Unique `(player_id, season_id)` on `team_players`: one team per player per season |
| `0012_schedule_skips.sql` | `schedule_skips` (skipped weeks shown on the schedule) |
| `0013_season_type_summer.sql` | Adds `summer` to `season_type` |
| `0014_season_scoring.sql` | `seasons.point_system` (`2-1-0` or `3-2-1`) and `tiebreakers` |
| `0015_playoff_quarterfinals.sql` | Adds `qf1`–`qf4` to `playoff_round` (top-8 bracket) |
| `0016_season_regular_weeks.sql` | `seasons.regular_weeks`, backfilled from start and end dates |
| `0017_season_default_location.sql` | `seasons.default_location` |
| `0018_fix_captain_sync_search_path.sql` | Captain-sync trigger functions become `security definer` with a pinned `search_path` (fixes deleting an auth user) |
| `0019_admin_user_last_sign_in.sql` | `admin_user_last_sign_in()` for the admin Users page |
| `0020_availability_admin_captain_rls.sql` | `game_availability` RLS for admins and team captains |
| `0021_scorekeeper_start_game.sql` | Scorekeepers may write appearances on scheduled games and move a game from `scheduled` to `live` |
| `0022_game_subs.sql` | `game_subs` and `add_new_game_sub()`; the captain availability policy now checks the game's season |
| `0023_game_write_ups.sql` | `write_up_kind` enum and `game_write_ups` (AI previews and recaps) |
| `0024_scorekeeper_availability.sql` | Scorekeepers may write `game_availability` on scheduled and live games |
| `0025_game_appearance_position.sql` | `game_appearances.position` (nullable) |
| `0026_write_up_input.sql` | `game_write_ups.input` (the JSON sent to the model) |
| `0027_posts.sql` | Message board: `posts`, `is_linked_player()`, threading, rate-limit and locked-column triggers (#140) |
| `0028_season_finalize.sql` | `seasons.finalized_at`; goalie `wins`, `losses`, `ot_losses` on `season_player_stats` |
| `0029_season_recaps.sql` | `season_recaps` (published AI season summary) and admin-only `season_recap_drafts` |
| `0030_season_media.sql` | `season_media`: the recap photo, video and PDF gallery (files live in Vercel Blob) |
| `0031_standings_tiebreakers.sql` | Default `seasons.tiebreakers` becomes `{pim,ga,gf}`; updates rows still on the old `{wins,diff,gf}` |
| `0032_game_voice_log.sql` | `game_voice_log`: admin-only record of voice scorekeeper activity per game |
| `0033_ai_usage_costs.sql` | `ai_usage_events` (admin read; service-role inserts) and `ai_price_table` (admin edit), seeded with LiveKit prices. See [`COSTS.md`](./COSTS.md). |
| `0034_tts_audio_seconds_price.sql` | $0 `ai_price_table` row for `cartesia/sonic-3` `tts_audio_seconds` (Sonic 3 bills per character), so voice sessions aren't flagged unpriced |
| `0035_fishaudio_tts_price.sql` | `ai_price_table` rows for `fishaudio/s2.1-pro` (the Milkman's voice): `tts_characters` at $15 per 1M, `tts_audio_seconds` at $0 |
| `0036_milkman_settings.sql` | `milkman_settings`: one row of Milkman model choices, edited on `/admin/settings` |
| `0037_gemma_llm_price.sql` | `ai_price_table` rows for `google/gemma-4-31b-it` (both agents' LLM): $0.40 input, $0.20 cached, $1.20 output per 1M tokens |

`0003`, `0013` and `0015` add enum values on their own because Postgres won't use a new enum value in the transaction that adds it.

## Enums

| Enum | Values |
| --- | --- |
| `season_type` | `spring`, `summer`, `fall`, `winter` |
| `player_position` | `forward`, `defense`, `goalie` |
| `game_status` | `scheduled`, `live`, `final` |
| `game_decided_in` | `regulation`, `ot`, `shootout` |
| `game_kind` | `regular`, `playoff` |
| `playoff_round` | `qf1`, `qf2`, `qf3`, `qf4`, `sf1`, `sf2`, `final` |
| `availability_status` | `in`, `out` |
| `write_up_kind` | `preview`, `recap` |
| `game_event_type` | `goal`, `penalty` |
| `penalty_shot_result` | `goal`, `saved` |
| `content_section` | `rules`, `faq`, `league` |
| `account_request_status` | `pending`, `approved`, `denied` |
| `user_role` | `admin`, `scorekeeper`, `team_captain`, `player` |

## Tables

### Seasons, teams and players

| Table | Key | What it holds |
| --- | --- | --- |
| `seasons` | `id`; unique `(season_type, year)` | `is_current` (a partial unique index allows at most one), `end_date` (nullable), `period_length_minutes` (default 17), `point_system` (`'2-1-0'` or `'3-2-1'`, default `3-2-1`), `tiebreakers` (`text[]`, default `{pim,ga,gf}`: fewest PIM, fewest goals against, most goals for), `regular_weeks`, `default_location`, `finalized_at` (set by Finalize, cleared by Reset) |
| `teams` | `id`; `slug` and `name` unique within a season | `season_id`, `color`, `logo_url` |
| `players` | `id` | League-wide identity: `first_name`, `last_name`, `photo_url`. `user_id` is an optional link to `auth.users`, set by an admin; unique when present. |
| `team_players` | `(team_id, player_id)`; unique `(player_id, season_id)` | Roster membership: `season_id`, `jersey_number`, `position`, `is_captain` (a label; no account needed) |
| `schedule_skips` | unique `(season_id, skip_date)` | Weeks skipped mid-season, with a `reason`. Shown on the schedule. |

### Games

| Table | Key | What it holds |
| --- | --- | --- |
| `games` | `id` | `home_team_id` and `away_team_id` (must differ; null only for playoff placeholders waiting for seeding), `status`, `kind`, `playoff_round` (at most one game per round per season), `home_score`, `away_score`, `period`, `clock_seconds` (default 1020, which is 17:00), `decided_in` (null until final), `shootout_home_goals`, `shootout_away_goals` |
| `game_events` | `id` | `type` (`goal` or `penalty`), `period`, `clock_seconds`, plus scorer and assists, or penalty fields. A check constraint enforces the shape: goals have a `player_id` and no penalty fields; penalties need `penalty_type`, `penalty_shot_result` and `penalty_shot_taker_id`, and no assists. |
| `game_appearances` | `(game_id, player_id)` | One row per player who played. `is_sub`; `position` (since `0025`, null on older rows). Games played is a count of these rows. |
| `game_availability` | `(game_id, player_id)` | Pre-game check-in: `status` (`in` or `out`), `updated_at`. No row means no answer. `startGame` and `updateRoster` write the scorekeeper's check-in back here. |
| `game_subs` | `(game_id, player_id)` | Subs lined up before a game by a captain or admin: `team_id`, `position`, `added_by`. The scorekeeper's check-in starts with them ticked; `startGame` turns them into `is_sub` appearances. |
| `game_write_ups` | `(game_id, kind)` | AI `preview` or `recap`: `headline`, `body`, `model`, `generated_at`, `edited_at`, `edited_by`, `hidden`, and `input` (the exact JSON sent to the model; null before `0026`). The server writes them with the service role (daily cron and after a game is finalized). Reruns never overwrite one. |
| `game_voice_log` | `id` | One row per voice scorekeeper exchange: `game_id`, `kind` (`user` = what the scorekeeper said, `agent` = the agent's reply, `tool` = a command, with `tool`, `args` and `result` JSON), `text`, `created_by`, `created_at`. The scorekeeper's tab writes it through `logVoice`; `lib/voice/log.ts` checks and size-caps rows. Shown collapsed on the game page. |

The display position for a player in a game comes from `resolvePosition` in `lib/box-score.ts`: the appearance, then `game_subs`, then `team_players`, then `"forward"`.

### Stats, awards and recaps

| Table | Key | What it holds |
| --- | --- | --- |
| `season_player_stats` | `(season_id, player_id)` | Saved season totals: CSV imports for old seasons, and regular-season totals written by **Finalize season** (`/admin/seasons/[id]/finalize`, logic in `lib/season-finalize.ts`). Past-season pages and `/stats/all-time` read it. Goalie `wins`, `losses`, `ot_losses` are null for imported seasons. |
| `player_awards` | `id` | Awards per player and season (`award_type` text; a player can win more than once). Finalize replaces the season's `champion`, `mvp`, `mvd`, `vezina`, `sniper`, `playmaker` and `goon` rows and leaves other types alone (such as imported `most_hat_tricks`). |
| `season_recaps` | `season_id` | The published AI summary on `/seasons/[slug]/recap`: `summary_markdown`, `input` (the facts JSON sent to the model), `model`, `generated_at`, `edited_by`, `edited_at`, `published` (Unpublish sets it false), `published_at` |
| `season_recap_drafts` | `season_id` | The admin working copy, same shape with `draft_markdown`. Generate, Regenerate and Edit write here; Publish copies it into `season_recaps` and deletes the draft. It is a separate table because RLS can't hide one column of a public row. |
| `season_media` | `id` | The recap gallery. The file is in Vercel Blob: `blob_url`, and a unique `pathname` under `seasons/{slug}/` (`dev/seasons/{slug}/` outside production). The row holds `content_type`, `size_bytes`, optional `width` and `height`, `caption` (up to 300 chars), `uploaded_by`, `sort_order`. |

### Content and message board

| Table | Key | What it holds |
| --- | --- | --- |
| `content_pages` | unique `(section, slug)` | Markdown `body_md` for `/about/*` |
| `posts` | `id` | Message board (#140). `game_id` null means the site board; otherwise it's that game's discussion. `parent_id` null means a top-level post; otherwise a reply (one level only). `body` is 1–2000 chars after trimming. Only `body` can change; `edited_at` is set when it does. Triggers enforce this (see [Triggers](#triggers)). |

### Users and roles

| Table | Key | What it holds |
| --- | --- | --- |
| `user_roles` | `user_id` | The user's one `role`. RLS keys off this. Multiple roles are planned in [`initial-build/MULTI-ROLE.md`](./initial-build/MULTI-ROLE.md). |
| `user_profiles` | `user_id` | Private contact info: `email`, `phone`, `full_name`. Never shown on public pages. |
| `team_captains` | `(team_id, season_id)`; unique `(user_id, season_id)` | A row *is* the captain role. Since `0010`, `reconcile_team_captain()` builds it from `team_players.is_captain`, and only when the captain's player has a linked account. Public read. |
| `account_requests` | `id` | **Legacy** from before open signup. Kept, but nothing uses it. |

### AI usage and settings

| Table | Key | What it holds |
| --- | --- | --- |
| `ai_usage_events` | `id`; unique `(source, session_id, model, metric)` | One row per session, model and metric. `source` (`scorekeeper_agent`, `milkman`, `write_ups`, `other`), `session_id`, optional `user_id` and `game_id`, `provider`, `model`, `metric`, `quantity`, `est_cost_usd` (null = no known price, shown as "unpriced"), `meta` JSON. Re-reporting a session replaces its rows. Written with the service role by `/api/admin/usage/ingest` and `lib/usage/record.ts`. |
| `ai_price_table` | `id`; unique `(model, unit, effective_from)` | Unit prices for cost estimates: `model`, `unit`, `usd_per_unit`, `effective_from`, `note`. Edit prices on `/admin/costs`, not in a migration. |
| `milkman_settings` | `id` (always 1) | The Milkman's models: `stt_model`, `stt_language`, `llm_model`, `tts_model`, `tts_voice`, `updated_at`, `updated_by`. Null means use the env or code default. The allowed models live in `lib/milkman/models.ts`, so a new model needs no migration. |

`metric` and `unit` are one of: `agent_session_minutes`, `stt_audio_seconds`, `llm_input_tokens`, `llm_output_tokens`, `llm_cached_tokens`, `tts_characters`, `tts_audio_seconds`.

## Helper functions (RLS)

All are `security definer` with `search_path = public`, and check `auth.uid()`.

| Function | Added | What it does |
| --- | --- | --- |
| `is_admin()` | `0001` | Role is `admin` |
| `is_scorekeeper_or_admin()` | `0004` | Role is `scorekeeper` or `admin` |
| `is_team_captain_or_admin()` | `0004` | Role is `team_captain` or `admin` |
| `is_linked_player()` | `0027` | A `players` row has `user_id = auth.uid()`. Gates posting. |
| `current_user_role()` | `0001` | Returns the one role. Legacy; to be removed under the multi-role plan. |
| `reconcile_team_captain(team, season)` | `0010` | Rebuilds that team and season's `team_captains` row from the `is_captain` roster row, only if the player has a linked account |
| `add_new_game_sub(game_id, team_id, first, last, position)` | `0022` | Creates a player and its `game_subs` row in one step. Checks the caller is an admin, or that team's captain for the game's season, and that the game is scheduled. Lets captains add new subs without insert rights on `players`. |
| `admin_user_last_sign_in()` | `0019` | Returns `auth.users.last_sign_in_at` per user. Raises unless `is_admin()`. |

`is_scorer_or_admin()` from `0001` was dropped in `0004`.

## Triggers

| Trigger | On | What it does |
| --- | --- | --- |
| `on_auth_user_created` | `auth.users` after insert | Runs `handle_new_auth_user()`: inserts a `user_profiles` row (email, phone and full name from `raw_user_meta_data`) and a `user_roles` row with role `player`. Both skip on conflict. |
| `team_captains_sync_assign` / `team_captains_sync_unassign` | `team_captains` | Adding a captain row promotes `player` to `team_captain`. Removing the user's last row demotes `team_captain` to `player`. Never changes `admin` or `scorekeeper`. |
| `team_players_captain_sync` | `team_players` after insert, update, delete | Calls `reconcile_team_captain()` so captain labels keep `team_captains` in step. `security definer` since `0018`. |
| `players_userid_captain_sync` | `players` after update of `user_id` | Same, for account links. `security definer` since `0018`. |
| `games_touch_updated_at`, `content_pages_touch_updated_at`, `user_profiles_set_updated_at` | `games`, `content_pages`, `user_profiles` | Keep `updated_at` current |
| `posts_before_insert` | `posts` | Locks per author (`pg_advisory_xact_lock`) so concurrent inserts queue. Sets `created_at = now()` and `edited_at = null`, so clients can't back-date or pre-mark a post. Trims `body` (`btrim(body, E' \t\r\n')`) before the check constraint runs. Rejects a reply whose parent is a reply or belongs to another game (`posts_invalid_parent`). Rate limit: 5 posts per minute and 50 per 24 hours per author (`posts_rate_limited`). |
| `posts_before_update` | `posts` | Rejects changes to `id`, `author_id`, `game_id`, `parent_id`, `created_at` (`posts_immutable_column`). Trims `body` before comparing, and sets `edited_at` only when `body` changes. A column grant wouldn't work here, because `seed.sql` re-grants all table privileges locally. |

## Row-level security

| Table | Read | Write |
| --- | --- | --- |
| `seasons`, `teams`, `team_players`, `content_pages`, `season_player_stats`, `player_awards` | Anyone | Admin |
| `players` | Anyone | Admin; scorekeepers may also insert (on-the-fly subs) |
| `games` | Anyone | Admin. Scorekeepers may update a `scheduled` or `live` game, and the result must be `live` or `final` (`0021`). So they can start and finish games but not edit the schedule. |
| `game_appearances` | Anyone | Admin. Scorekeepers while the game is `scheduled` or `live` (`0021`). |
| `game_events` | Anyone | Admin. Scorekeepers while the game is `live`. |
| `game_availability` | Anyone | A player for their own row; a captain for their own team's players in that season (`0020`, `0022`); scorekeepers while the game is `scheduled` or `live`, so `startGame` and `updateRoster` can write the check-in (`0024`); admin |
| `game_subs` | Anyone | Admin; a captain for their own team, that season, while the game is `scheduled` |
| `schedule_skips`, `team_captains`, `season_media` | Anyone | Admin |
| `game_write_ups` | Anyone, unless `hidden`; admins see all | Admin. Generated rows are written with the service role. |
| `game_voice_log` | Admin | Insert only, by a scorekeeper or admin as themselves (`created_by = auth.uid()`) |
| `posts` | Anyone | Insert: a linked player, as themselves. Update (body only, via trigger): the author or an admin. Delete: admin (replies cascade). |
| `season_recaps` | Anyone while `published`; admins see all | Admin |
| `season_recap_drafts` | Admin | Admin |
| `user_roles` | Your own row; admins see all | Admin |
| `user_profiles` | Yourself, admins and team captains. Anonymous users get nothing: there is no public policy. | Yourself (update your own row); admin |
| `account_requests` | Admin | Anyone may insert; admin may update |
| `ai_usage_events` | Admin | No user writes; the service role inserts. No anonymous access. |
| `ai_price_table` | Admin | Admin. No anonymous access. |
| `milkman_settings` | Any signed-in user, so the Milkman token route can pass the chosen models to the agent. No anonymous access. | Admin |
