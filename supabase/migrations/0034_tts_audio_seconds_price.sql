-- LiveKit Inference bills Cartesia Sonic 3 per character, but the agent reporter
-- also sends tts_audio_seconds. Without a price row those rows are stored
-- unpriced and every voice session is flagged on /admin/costs.
insert into ai_price_table (model, unit, usd_per_unit, effective_from, note) values
  ('cartesia/sonic-3', 'tts_audio_seconds', 0, '2026-01-01', 'Billed per character (tts_characters); audio seconds are free')
on conflict (model, unit, effective_from) do nothing;
