-- AI / LiveKit usage and cost tracking (admin /admin/costs).
--
--   ai_usage_events — one row per (session, model, metric); written server-side
--                     by POST /api/admin/usage/ingest and lib/usage/record.ts
--                     using the service-role key. Admin read only.
--   ai_price_table  — unit prices used to estimate cost. Admin editable.
--
-- Prices are seeded from LiveKit's published pricing (see docs/COSTS.md).
-- Rates change; edit them on /admin/costs rather than in a new migration.

create table ai_usage_events (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  source        text not null check (source in ('scorekeeper_agent', 'milkman', 'write_ups', 'other')),
  session_id    text not null check (char_length(session_id) between 1 and 200),
  user_id       uuid references auth.users(id) on delete set null,
  game_id       uuid references games(id) on delete set null,
  provider      text,
  model         text not null check (char_length(model) between 1 and 200),
  metric        text not null check (metric in (
                  'agent_session_minutes', 'stt_audio_seconds',
                  'llm_input_tokens', 'llm_output_tokens', 'llm_cached_tokens',
                  'tts_characters', 'tts_audio_seconds')),
  quantity      numeric(18, 4) not null check (quantity >= 0),
  -- null = no price was known when recorded (shown as "unpriced" in the UI).
  est_cost_usd  numeric(14, 8) check (est_cost_usd is null or est_cost_usd >= 0),
  meta          jsonb not null default '{}'::jsonb
);

-- Re-reporting a session replaces its rows instead of double counting.
create unique index ai_usage_events_dedupe
  on ai_usage_events (source, session_id, model, metric);
create index ai_usage_events_created_at on ai_usage_events (created_at desc);
create index ai_usage_events_session on ai_usage_events (session_id);

create table ai_price_table (
  id              uuid primary key default gen_random_uuid(),
  model           text not null check (char_length(model) between 1 and 200),
  unit            text not null check (unit in (
                    'agent_session_minutes', 'stt_audio_seconds',
                    'llm_input_tokens', 'llm_output_tokens', 'llm_cached_tokens',
                    'tts_characters', 'tts_audio_seconds')),
  usd_per_unit    numeric(20, 12) not null check (usd_per_unit >= 0),
  effective_from  date not null default current_date,
  note            text,
  created_at      timestamptz not null default now(),
  unique (model, unit, effective_from)
);

alter table ai_usage_events enable row level security;
alter table ai_price_table enable row level security;

create policy ai_usage_events_admin_read on ai_usage_events
  for select to authenticated using (public.is_admin());

create policy ai_price_table_admin_read on ai_price_table
  for select to authenticated using (public.is_admin());
create policy ai_price_table_admin_insert on ai_price_table
  for insert to authenticated with check (public.is_admin());
create policy ai_price_table_admin_update on ai_price_table
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ai_price_table_admin_delete on ai_price_table
  for delete to authenticated using (public.is_admin());

-- No anon access of any kind; events are only inserted with the service role.
revoke all on ai_usage_events from anon;
revoke all on ai_price_table from anon;

-- Seed: LiveKit Cloud pricing (get_pricing_info, 2026-12-02).
--   Agent session minutes: $0.01/min after the plan's included minutes
--     (Build includes 1,000/mo; Ship 5,000; Scale 50,000).
--   Deepgram Nova-3 (monolingual): $0.0048/min Build/Ship -> /60 per second.
--   GPT-4.1 mini $0.40 in / $0.10 cached / $1.60 out per 1M tokens.
--   GPT-4.1 $2.00 / $0.50 / $8.00; GPT-4.1 nano $0.10 / $0.03 / $0.40.
--   Cartesia Sonic 3: $50 per 1M characters (Build/Ship).
insert into ai_price_table (model, unit, usd_per_unit, effective_from, note) values
  ('livekit/agent-session',  'agent_session_minutes', 0.01,          '2026-01-01', 'LiveKit Cloud agent session minutes, list price after included minutes'),
  ('deepgram/nova-3',        'stt_audio_seconds',     0.00008,       '2026-01-01', 'LiveKit Inference: $0.0048/min (Build/Ship)'),
  ('openai/gpt-4.1-mini',    'llm_input_tokens',      0.0000004,     '2026-01-01', 'LiveKit Inference: $0.40 per 1M'),
  ('openai/gpt-4.1-mini',    'llm_cached_tokens',     0.0000001,     '2026-01-01', 'LiveKit Inference: $0.10 per 1M'),
  ('openai/gpt-4.1-mini',    'llm_output_tokens',     0.0000016,     '2026-01-01', 'LiveKit Inference: $1.60 per 1M'),
  ('openai/gpt-4.1',         'llm_input_tokens',      0.000002,      '2026-01-01', 'LiveKit Inference: $2.00 per 1M'),
  ('openai/gpt-4.1',         'llm_cached_tokens',     0.0000005,     '2026-01-01', 'LiveKit Inference: $0.50 per 1M'),
  ('openai/gpt-4.1',         'llm_output_tokens',     0.000008,      '2026-01-01', 'LiveKit Inference: $8.00 per 1M'),
  ('openai/gpt-4.1-nano',    'llm_input_tokens',      0.0000001,     '2026-01-01', 'LiveKit Inference: $0.10 per 1M'),
  ('openai/gpt-4.1-nano',    'llm_cached_tokens',     0.00000003,    '2026-01-01', 'LiveKit Inference: $0.03 per 1M'),
  ('openai/gpt-4.1-nano',    'llm_output_tokens',     0.0000004,     '2026-01-01', 'LiveKit Inference: $0.40 per 1M'),
  ('cartesia/sonic-3',       'tts_characters',        0.00005,       '2026-01-01', 'LiveKit Inference: $50 per 1M characters (Build/Ship)');
