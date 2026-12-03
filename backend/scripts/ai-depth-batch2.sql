-- AI depth batch 2: pending manual production execution. Do not execute automatically.
create table if not exists public.app_ai_plans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  volunteer_id uuid not null,
  period text,
  items jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_ai_plans_items_array check (jsonb_typeof(items) = 'array')
);
create index if not exists idx_app_plans_student on public.app_ai_plans(student_id, created_at desc);
create index if not exists idx_app_plans_volunteer on public.app_ai_plans(volunteer_id, created_at desc);
-- Access is exclusively through the authenticated backend service-role client.
alter table public.app_ai_plans enable row level security;
revoke all on public.app_ai_plans from anon, authenticated;
grant select, insert, update, delete on public.app_ai_plans to service_role;
comment on column public.app_ai_plans.items is '[{id,text,goal,minutes,done,done_at}]; generated text carries an AI label';
