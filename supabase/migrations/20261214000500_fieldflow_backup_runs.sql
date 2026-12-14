create table if not exists public.fieldflow_backup_runs (
 id uuid primary key default gen_random_uuid(),
 report_date date not null unique,
 status text not null check(status in ('running','sent','failed')),
 recipients text[] not null default '{}',
 record_counts jsonb not null default '{}'::jsonb,
 provider_message_id text,
 started_at timestamptz not null default now(),
 sent_at timestamptz,
 error text
);
alter table public.fieldflow_backup_runs enable row level security;
revoke all on public.fieldflow_backup_runs from anon, authenticated;
grant all on public.fieldflow_backup_runs to service_role;
