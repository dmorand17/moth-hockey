-- Voice scorekeeper log: everything said to and by the voice agent during a
-- game, and each command it ran with its inputs and result. Written by the
-- scorekeeper's tab under their own session; read by admins only.

create table game_voice_log (
  id bigint generated always as identity primary key,
  game_id uuid not null references games(id) on delete cascade,
  -- 'user' = the scorekeeper's words, 'agent' = the agent's reply, 'tool' = a command run.
  kind text not null check (kind in ('user', 'agent', 'tool')),
  text text not null default '' check (char_length(text) <= 2000),
  tool text check (char_length(tool) <= 64),
  args jsonb,
  result jsonb,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index game_voice_log_game on game_voice_log (game_id, id);

alter table game_voice_log enable row level security;

create policy "admins read voice log" on game_voice_log for select
  using (public.is_admin());

create policy "scorekeepers write voice log" on game_voice_log for insert
  with check (public.is_scorekeeper_or_admin() and created_by = auth.uid());
