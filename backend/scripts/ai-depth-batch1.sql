-- Execute on the existing Supabase database before deploying AI depth batch 1.
-- Suggestions and trends keep sources/risk inside their existing content JSON.
begin;
alter table public.app_growth_poems add column if not exists sources jsonb not null default '[]'::jsonb
  check (jsonb_typeof(sources) = 'array');
alter table public.app_ai_suggestions drop constraint if exists app_ai_suggestions_kind_check;
alter table public.app_ai_suggestions add constraint app_ai_suggestions_kind_check
  check (kind in ('suggest', 'poem', 'trend'));
commit;
