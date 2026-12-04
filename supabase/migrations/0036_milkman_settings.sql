-- Milkman model settings (admin /admin/ai). One row (id = 1). Null columns mean
-- "use the env / code default". The allowlist lives in application code
-- (lib/milkman/models.ts), not here, so new models don't need a migration.
--
-- Writes are admin-only. Authenticated users may read so the Milkman token
-- route can attach the chosen models to the agent dispatch (a regular member
-- starts the session). Model ids are not sensitive.

create table milkman_settings (
  id            int primary key default 1 check (id = 1),
  stt_model     text check (stt_model is null or char_length(btrim(stt_model)) between 1 and 200),
  stt_language  text check (stt_language is null or char_length(btrim(stt_language)) between 1 and 32),
  llm_model     text check (llm_model is null or char_length(btrim(llm_model)) between 1 and 200),
  tts_model     text check (tts_model is null or char_length(btrim(tts_model)) between 1 and 200),
  tts_voice     text check (tts_voice is null or char_length(btrim(tts_voice)) between 1 and 200),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) on delete set null
);

alter table milkman_settings enable row level security;

create policy milkman_settings_authenticated_read on milkman_settings
  for select to authenticated using (true);
create policy milkman_settings_admin_insert on milkman_settings
  for insert to authenticated with check (public.is_admin());
create policy milkman_settings_admin_update on milkman_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy milkman_settings_admin_delete on milkman_settings
  for delete to authenticated using (public.is_admin());

revoke all on milkman_settings from anon;
grant select on milkman_settings to authenticated;
grant insert, update, delete on milkman_settings to authenticated;
