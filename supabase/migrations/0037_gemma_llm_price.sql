-- Both voice agents default to Gemma 4 31B on LiveKit Inference. Prices are the
-- same on all plans: $0.40 per 1M input tokens, $0.20 per 1M cached input
-- tokens, $1.20 per 1M output tokens.
insert into ai_price_table (model, unit, usd_per_unit, effective_from, note) values
  ('google/gemma-4-31b-it', 'llm_input_tokens',  0.0000004, '2026-01-01', 'LiveKit Inference: $0.40 per 1M'),
  ('google/gemma-4-31b-it', 'llm_cached_tokens', 0.0000002, '2026-01-01', 'LiveKit Inference: $0.20 per 1M'),
  ('google/gemma-4-31b-it', 'llm_output_tokens', 0.0000012, '2026-01-01', 'LiveKit Inference: $1.20 per 1M')
on conflict (model, unit, effective_from) do nothing;
