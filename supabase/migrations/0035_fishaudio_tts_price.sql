-- The Milkman speaks with Fish Audio S2.1 Pro on LiveKit Inference: $15 per
-- 1M characters on all plans. Like Sonic 3, it is billed per character, but the
-- agent reporter also sends tts_audio_seconds, which needs a zero price so the
-- rows are not flagged as unpriced on /admin/costs.
insert into ai_price_table (model, unit, usd_per_unit, effective_from, note) values
  ('fishaudio/s2.1-pro', 'tts_characters', 0.000015, '2026-01-01', 'LiveKit Inference: $15 per 1M characters (all plans)'),
  ('fishaudio/s2.1-pro', 'tts_audio_seconds', 0, '2026-01-01', 'Billed per character (tts_characters); audio seconds are free')
on conflict (model, unit, effective_from) do nothing;
